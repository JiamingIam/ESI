#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdint.h>

/* Matches the read-only view of the operation written by ToolActivation. */
typedef struct {
    uint64_t editor;
    uint64_t frame;
    uint32_t editorPid;
    uint32_t toolPid;
    uint32_t lastInput;
    uint32_t expires;
    uint32_t chemDraw;
} ActivationScope;

static BOOL IsLaunchWindow(HWND window, HWND editor, BOOL chemDraw)
{
    static const wchar_t suffix[] = L"QWindowIcon";
    wchar_t className[80];
    int length = GetClassNameW(window, className, ARRAYSIZE(className));
    if (!length) return FALSE;
    int suffixLength = ARRAYSIZE(suffix) - 1;
    LONG_PTR style = GetWindowLongPtrW(window, GWL_STYLE);
    if (style & WS_CHILD) return FALSE;
    LONG_PTR extra = GetWindowLongPtrW(window, GWL_EXSTYLE);
    // The programs can add WS_EX_LAYERED after Windows has tried to activate the splash.
    LONG_PTR splash = WS_EX_TOOLWINDOW | WS_EX_TOPMOST;
    BOOL hasSplashStyle = (extra & splash) == splash && !(style & (WS_CAPTION | WS_SYSMENU));
    HWND owner = GetWindow(window, GW_OWNER);
    wchar_t title[80];
    if (chemDraw) {
        if (lstrcmpW(className, L"CSWFrame") == 0) return !owner || owner == editor;
        return hasSplashStyle && !owner && length >= 4 &&
            className[0] == L'A' && className[1] == L'T' && className[2] == L'L' && className[3] == L':' &&
            GetWindowTextW(window, title, ARRAYSIZE(title)) == 0;
    }
    if (length < suffixLength || lstrcmpW(className + length - suffixLength, suffix) != 0) return FALSE;
    if (hasSplashStyle) return TRUE;
    if (owner && owner != editor) return FALSE;
    return GetWindowTextW(window, title, ARRAYSIZE(title)) && lstrcmpW(title, L"MestReNova") == 0;
}

static BOOL KeepEditorForeground(const ActivationScope *scope, HWND window)
{
    HWND editor = (HWND)(uintptr_t)scope->editor;
    if (!editor || GetForegroundWindow() != editor || (LONG)(GetTickCount() - scope->expires) >= 0) return FALSE;

    LASTINPUTINFO input;
    input.cbSize = sizeof(input);
    if (!GetLastInputInfo(&input) || input.dwTime != scope->lastInput) return FALSE;
    DWORD pid;
    if (!GetWindowThreadProcessId(editor, &pid) || pid != scope->editorPid) return FALSE;
    if (!GetWindowThreadProcessId(window, &pid) || pid != scope->toolPid) return FALSE;

    if (!scope->frame) return IsLaunchWindow(window, editor, scope->chemDraw != 0);
    return window == (HWND)(uintptr_t)scope->frame && GetWindow(window, GW_OWNER) == editor;
}

/* Windows runs this callback only on the specific tool thread passed by ESI. */
__declspec(dllexport) LRESULT CALLBACK ToolActivationProc(int code, WPARAM window, LPARAM data)
{
    const CBTACTIVATESTRUCT *activation = (const CBTACTIVATESTRUCT *)data;
    if (code == HCBT_ACTIVATE && activation && !activation->fMouse) {
        wchar_t name[80];
        wsprintfW(name, L"Local\\ESI.ToolActivation.%lu", GetCurrentThreadId());
        HANDLE map = OpenFileMappingW(FILE_MAP_READ, FALSE, name);
        if (map) {
            const ActivationScope *scope = MapViewOfFile(map, FILE_MAP_READ, 0, 0, sizeof(ActivationScope));
            BOOL keepEditor = scope && KeepEditorForeground(scope, (HWND)window);
            if (scope) UnmapViewOfFile(scope);
            CloseHandle(map);
            if (keepEditor) return 1;
        }
    }
    return CallNextHookEx(NULL, code, window, data);
}

BOOL WINAPI DllMain(HINSTANCE instance, DWORD reason, LPVOID reserved)
{
    (void)instance;
    (void)reason;
    (void)reserved;
    return TRUE;
}
