// ESI (Editor Supporting Information) - Windows interop declarations (from the verification lab, rounds 1-8). C# 5.
// C# 5 / .NET Framework 4.x compatible (compiled on the target with the built-in csc.exe).
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using ComTypes = System.Runtime.InteropServices.ComTypes;

namespace ResearchWorkspace
{
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT
    {
        public int left, top, right, bottom;
        public RECT(int l, int t, int r, int b) { left = l; top = t; right = r; bottom = b; }
        public int Width { get { return right - left; } }
        public int Height { get { return bottom - top; } }
        public override string ToString() { return left + "," + top + "," + right + "," + bottom; }
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct SIZEL { public int cx, cy; }

    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int x, y; }

    [StructLayout(LayoutKind.Sequential)]
    public struct MSG
    {
        public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam; public uint time; public POINT pt;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct OLEINPLACEFRAMEINFO
    {
        public uint cb; public int fMDIApp; public IntPtr hwndFrame; public IntPtr haccel; public uint cAccelEntries;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct OLEMENUGROUPWIDTHS
    {
        [MarshalAs(UnmanagedType.ByValArray, SizeConst = 6)] public int[] width;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct OLEVERB
    {
        public int lVerb;
        [MarshalAs(UnmanagedType.LPWStr)] public string lpszVerbName;
        public uint fuFlags;
        public uint grfAttribs;
    }

    [ComImport, Guid("00000104-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IEnumOLEVERB
    {
        [PreserveSig] int Next(int celt, [Out, MarshalAs(UnmanagedType.LPArray, SizeParamIndex = 0)] OLEVERB[] rgelt, out int pceltFetched);
        [PreserveSig] int Skip(int celt);
        [PreserveSig] int Reset();
        [PreserveSig] int Clone(out IEnumOLEVERB ppenum);
    }

    // WebView2's file-system handle and file objects (WebView2.idl), as plain COM interfaces. The SDK's own
    // Microsoft.Web.WebView2.Core.Raw types cannot be named in this program: the C# compiler that comes with
    // Windows treats them as embedded interop types (error CS1748, first M2 build).
    [ComImport, Guid("c65100ac-0de2-5551-a362-23d9bd1d0e1f"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IWebViewFileSystemHandle
    {
        [PreserveSig] int GetKind(out int kind);   // 0 = file, 1 = folder
        [PreserveSig] int GetPath([MarshalAs(UnmanagedType.LPWStr)] out string path);
        [PreserveSig] int GetPermission(out int permission);
    }

    [ComImport, Guid("f2c19559-6bc1-4583-a757-90021be9afec"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IWebViewFile
    {
        [PreserveSig] int GetPath([MarshalAs(UnmanagedType.LPWStr)] out string path);
    }

    [ComImport, Guid("0000000B-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IStorage
    {
        [PreserveSig] int CreateStream([MarshalAs(UnmanagedType.LPWStr)] string pwcsName, uint grfMode, uint reserved1, uint reserved2, out ComTypes.IStream ppstm);
        [PreserveSig] int OpenStream([MarshalAs(UnmanagedType.LPWStr)] string pwcsName, IntPtr reserved1, uint grfMode, uint reserved2, out ComTypes.IStream ppstm);
        [PreserveSig] int CreateStorage([MarshalAs(UnmanagedType.LPWStr)] string pwcsName, uint grfMode, uint reserved1, uint reserved2, out IStorage ppstg);
        [PreserveSig] int OpenStorage([MarshalAs(UnmanagedType.LPWStr)] string pwcsName, IStorage pstgPriority, uint grfMode, IntPtr snbExclude, uint reserved, out IStorage ppstg);
        [PreserveSig] int CopyTo(uint ciidExclude, IntPtr rgiidExclude, IntPtr snbExclude, IStorage pstgDest);
        [PreserveSig] int MoveElementTo([MarshalAs(UnmanagedType.LPWStr)] string pwcsName, IStorage pstgDest, [MarshalAs(UnmanagedType.LPWStr)] string pwcsNewName, uint grfFlags);
        [PreserveSig] int Commit(uint grfCommitFlags);
        [PreserveSig] int Revert();
        [PreserveSig] int EnumElements(uint reserved1, IntPtr reserved2, uint reserved3, out IntPtr ppenum);
        [PreserveSig] int DestroyElement([MarshalAs(UnmanagedType.LPWStr)] string pwcsName);
        [PreserveSig] int RenameElement([MarshalAs(UnmanagedType.LPWStr)] string pwcsOldName, [MarshalAs(UnmanagedType.LPWStr)] string pwcsNewName);
        [PreserveSig] int SetElementTimes([MarshalAs(UnmanagedType.LPWStr)] string pwcsName, IntPtr pctime, IntPtr patime, IntPtr pmtime);
        [PreserveSig] int SetClass(ref Guid clsid);
        [PreserveSig] int SetStateBits(uint grfStateBits, uint grfMask);
        [PreserveSig] int Stat(out ComTypes.STATSTG pstatstg, uint grfStatFlag);
    }

    [ComImport, Guid("0000010A-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IPersistStorage
    {
        [PreserveSig] int GetClassID(out Guid pClassID);
        [PreserveSig] int IsDirty();
        [PreserveSig] int InitNew(IStorage pStg);
        [PreserveSig] int Load(IStorage pStg);
        [PreserveSig] int Save(IStorage pStgSave, [MarshalAs(UnmanagedType.Bool)] bool fSameAsLoad);
        [PreserveSig] int SaveCompleted(IStorage pStgNew);
        [PreserveSig] int HandsOffStorage();
    }

    [ComImport, Guid("0000011e-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IOleCache
    {
        [PreserveSig] int Cache(ref ComTypes.FORMATETC pformatetc, int advf, out int pdwConnection);
        [PreserveSig] int Uncache(int dwConnection);
        [PreserveSig] int EnumCache(out IntPtr ppenumSTATDATA);
        [PreserveSig] int InitCache(ComTypes.IDataObject pDataObject);
        [PreserveSig] int SetData(ref ComTypes.FORMATETC pformatetc, ref ComTypes.STGMEDIUM pmedium, [MarshalAs(UnmanagedType.Bool)] bool fRelease);
    }

    [ComImport, Guid("00000118-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IOleClientSite
    {
        [PreserveSig] int SaveObject();
        [PreserveSig] int GetMoniker(uint dwAssign, uint dwWhichMoniker, out IntPtr ppmk);
        [PreserveSig] int GetContainer(out IntPtr ppContainer);
        [PreserveSig] int ShowObject();
        [PreserveSig] int OnShowWindow([MarshalAs(UnmanagedType.Bool)] bool fShow);
        [PreserveSig] int RequestNewObjectLayout();
    }

    [ComImport, Guid("00000112-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IOleObject
    {
        [PreserveSig] int SetClientSite(IOleClientSite pClientSite);
        [PreserveSig] int GetClientSite(out IOleClientSite ppClientSite);
        [PreserveSig] int SetHostNames([MarshalAs(UnmanagedType.LPWStr)] string szContainerApp, [MarshalAs(UnmanagedType.LPWStr)] string szContainerObj);
        [PreserveSig] int Close(uint dwSaveOption);
        [PreserveSig] int SetMoniker(uint dwWhichMoniker, IntPtr pmk);
        [PreserveSig] int GetMoniker(uint dwAssign, uint dwWhichMoniker, out IntPtr ppmk);
        [PreserveSig] int InitFromData(ComTypes.IDataObject pDataObject, [MarshalAs(UnmanagedType.Bool)] bool fCreation, uint dwReserved);
        [PreserveSig] int GetClipboardData(uint dwReserved, out ComTypes.IDataObject ppDataObject);
        [PreserveSig] int DoVerb(int iVerb, IntPtr lpmsg, IOleClientSite pActiveSite, int lindex, IntPtr hwndParent, ref RECT lprcPosRect);
        [PreserveSig] int EnumVerbs(out IEnumOLEVERB ppEnumOleVerb);
        [PreserveSig] int Update();
        [PreserveSig] int IsUpToDate();
        [PreserveSig] int GetUserClassID(out Guid pClsid);
        [PreserveSig] int GetUserType(uint dwFormOfType, [MarshalAs(UnmanagedType.LPWStr)] out string pszUserType);
        [PreserveSig] int SetExtent(uint dwDrawAspect, ref SIZEL psizel);
        [PreserveSig] int GetExtent(uint dwDrawAspect, out SIZEL psizel);
        [PreserveSig] int Advise(ComTypes.IAdviseSink pAdvSink, out int pdwConnection);
        [PreserveSig] int Unadvise(int dwConnection);
        [PreserveSig] int EnumAdvise(out IntPtr ppenumAdvise);
        [PreserveSig] int GetMiscStatus(uint dwAspect, out uint pdwStatus);
        [PreserveSig] int SetColorScheme(IntPtr pLogpal);
    }

    [ComImport, Guid("0000010D-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IViewObject
    {
        [PreserveSig] int Draw(uint dwDrawAspect, int lindex, IntPtr pvAspect, IntPtr ptd, IntPtr hdcTargetDev, IntPtr hdcDraw, IntPtr lprcBounds, IntPtr lprcWBounds, IntPtr pfnContinue, IntPtr dwContinue);
        [PreserveSig] int GetColorSet(uint dwDrawAspect, int lindex, IntPtr pvAspect, IntPtr ptd, IntPtr hicTargetDev, out IntPtr ppColorSet);
        [PreserveSig] int Freeze(uint dwDrawAspect, int lindex, IntPtr pvAspect, out uint pdwFreeze);
        [PreserveSig] int Unfreeze(uint dwFreeze);
        [PreserveSig] int SetAdvise(uint aspects, uint advf, ComTypes.IAdviseSink pAdvSink);
        [PreserveSig] int GetAdvise(out uint pAspects, out uint pAdvf, out ComTypes.IAdviseSink ppAdvSink);
    }

    [ComImport, Guid("00000114-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IOleWindow
    {
        [PreserveSig] int GetWindow(out IntPtr phwnd);
        [PreserveSig] int ContextSensitiveHelp([MarshalAs(UnmanagedType.Bool)] bool fEnterMode);
    }

    [ComImport, Guid("00000119-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IOleInPlaceSite
    {
        [PreserveSig] int GetWindow(out IntPtr phwnd);
        [PreserveSig] int ContextSensitiveHelp([MarshalAs(UnmanagedType.Bool)] bool fEnterMode);
        [PreserveSig] int CanInPlaceActivate();
        [PreserveSig] int OnInPlaceActivate();
        [PreserveSig] int OnUIActivate();
        [PreserveSig] int GetWindowContext(out IOleInPlaceFrame ppFrame, out IOleInPlaceUIWindow ppDoc, out RECT lprcPosRect, out RECT lprcClipRect, ref OLEINPLACEFRAMEINFO lpFrameInfo);
        [PreserveSig] int Scroll(SIZEL scrollExtant);
        [PreserveSig] int OnUIDeactivate([MarshalAs(UnmanagedType.Bool)] bool fUndoable);
        [PreserveSig] int OnInPlaceDeactivate();
        [PreserveSig] int DiscardUndoState();
        [PreserveSig] int DeactivateAndUndo();
        [PreserveSig] int OnPosRectChange([In] ref RECT lprcPosRect);
    }

    [ComImport, Guid("00000115-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IOleInPlaceUIWindow
    {
        [PreserveSig] int GetWindow(out IntPtr phwnd);
        [PreserveSig] int ContextSensitiveHelp([MarshalAs(UnmanagedType.Bool)] bool fEnterMode);
        [PreserveSig] int GetBorder(out RECT lprectBorder);
        [PreserveSig] int RequestBorderSpace([In] ref RECT pborderwidths);
        [PreserveSig] int SetBorderSpace(IntPtr pborderwidths);
        [PreserveSig] int SetActiveObject(IOleInPlaceActiveObject pActiveObject, [MarshalAs(UnmanagedType.LPWStr)] string pszObjName);
    }

    [ComImport, Guid("00000116-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IOleInPlaceFrame
    {
        [PreserveSig] int GetWindow(out IntPtr phwnd);
        [PreserveSig] int ContextSensitiveHelp([MarshalAs(UnmanagedType.Bool)] bool fEnterMode);
        [PreserveSig] int GetBorder(out RECT lprectBorder);
        [PreserveSig] int RequestBorderSpace([In] ref RECT pborderwidths);
        [PreserveSig] int SetBorderSpace(IntPtr pborderwidths);
        [PreserveSig] int SetActiveObject(IOleInPlaceActiveObject pActiveObject, [MarshalAs(UnmanagedType.LPWStr)] string pszObjName);
        [PreserveSig] int InsertMenus(IntPtr hmenuShared, ref OLEMENUGROUPWIDTHS lpMenuWidths);
        [PreserveSig] int SetMenu(IntPtr hmenuShared, IntPtr holemenu, IntPtr hwndActiveObject);
        [PreserveSig] int RemoveMenus(IntPtr hmenuShared);
        [PreserveSig] int SetStatusText([MarshalAs(UnmanagedType.LPWStr)] string pszStatusText);
        [PreserveSig] int EnableModeless([MarshalAs(UnmanagedType.Bool)] bool fEnable);
        [PreserveSig] int TranslateAccelerator(ref MSG lpmsg, ushort wID);
    }

    [ComImport, Guid("00000117-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IOleInPlaceActiveObject
    {
        [PreserveSig] int GetWindow(out IntPtr phwnd);
        [PreserveSig] int ContextSensitiveHelp([MarshalAs(UnmanagedType.Bool)] bool fEnterMode);
        [PreserveSig] int TranslateAccelerator(ref MSG lpmsg);
        [PreserveSig] int OnFrameWindowActivate([MarshalAs(UnmanagedType.Bool)] bool fActivate);
        [PreserveSig] int OnDocWindowActivate([MarshalAs(UnmanagedType.Bool)] bool fActivate);
        [PreserveSig] int ResizeBorder([In] ref RECT prcBorder, IOleInPlaceUIWindow pUIWindow, [MarshalAs(UnmanagedType.Bool)] bool fFrameWindow);
        [PreserveSig] int EnableModeless([MarshalAs(UnmanagedType.Bool)] bool fEnable);
    }

    [ComImport, Guid("00000113-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IOleInPlaceObject
    {
        [PreserveSig] int GetWindow(out IntPtr phwnd);
        [PreserveSig] int ContextSensitiveHelp([MarshalAs(UnmanagedType.Bool)] bool fEnterMode);
        [PreserveSig] int InPlaceDeactivate();
        [PreserveSig] int UIDeactivate();
        [PreserveSig] int SetObjectRects([In] ref RECT lprcPosRect, [In] ref RECT lprcClipRect);
        [PreserveSig] int ReactivateAndUndo();
    }

    public static class Native
    {
        public const uint STGM_READ = 0x0, STGM_WRITE = 0x1, STGM_READWRITE = 0x2, STGM_SHARE_EXCLUSIVE = 0x10, STGM_SHARE_DENY_WRITE = 0x20, STGM_CREATE = 0x1000;
        public const uint OLERENDER_DRAW = 1;
        public const uint DVASPECT_CONTENT = 1;
        public const uint OLECLOSE_SAVEIFDIRTY = 0, OLECLOSE_NOSAVE = 1;
        public const int OLEIVERB_PRIMARY = 0, OLEIVERB_SHOW = -1, OLEIVERB_OPEN = -2, OLEIVERB_HIDE = -3, OLEIVERB_UIACTIVATE = -4, OLEIVERB_INPLACEACTIVATE = -5;
        public const short CF_ENHMETAFILE = 14;
        public const int S_OK = 0, S_FALSE = 1;
        public const int E_NOTIMPL = unchecked((int)0x80004001), E_NOINTERFACE = unchecked((int)0x80004002), E_FAIL = unchecked((int)0x80004005);
        public const int WM_CLIPBOARDUPDATE = 0x031D;
        public const int GWL_STYLE = -16, GWL_EXSTYLE = -20;
        public const long WS_CHILD = 0x40000000L, WS_POPUP = 0x80000000L, WS_CAPTION = 0x00C00000L, WS_THICKFRAME = 0x00040000L,
                          WS_SYSMENU = 0x00080000L, WS_MINIMIZEBOX = 0x00020000L, WS_MAXIMIZEBOX = 0x00010000L, WS_VISIBLE = 0x10000000L,
                          WS_MAXIMIZE = 0x01000000L, WS_MINIMIZE = 0x20000000L;
        public const uint SWP_NOSIZE = 0x1, SWP_NOMOVE = 0x2, SWP_NOZORDER = 0x4, SWP_NOACTIVATE = 0x10, SWP_FRAMECHANGED = 0x20, SWP_SHOWWINDOW = 0x40, SWP_HIDEWINDOW = 0x80;
        public const uint SWP_NOOWNERZORDER = 0x200, SWP_NOSENDCHANGING = 0x400;

        public static readonly Guid IID_IOleObject = new Guid("00000112-0000-0000-C000-000000000046");
        public static readonly Guid CLSID_Mnova = new Guid("24279019-4929-4f35-a663-68eb78a1d139");
        public static readonly Guid CLSID_ChemDraw = new Guid("41BA6D21-A02E-11CE-8FD9-0020AFD1F20C");

        [DllImport("ole32.dll")] public static extern int OleInitialize(IntPtr pvReserved);
        [DllImport("ole32.dll")] public static extern int OleGetClipboard(out ComTypes.IDataObject ppDataObj);
        [DllImport("ole32.dll")] public static extern int OleQueryCreateFromData(ComTypes.IDataObject pSrcDataObject);
        [DllImport("ole32.dll")] public static extern int OleCreateFromData(ComTypes.IDataObject pSrcDataObj, ref Guid riid, uint renderopt, IntPtr pFormatEtc, IOleClientSite pClientSite, IStorage pStg, [MarshalAs(UnmanagedType.IUnknown)] out object ppvObj);
        [DllImport("ole32.dll")] public static extern int OleCreateFromFile(ref Guid rclsid, [MarshalAs(UnmanagedType.LPWStr)] string lpszFileName, ref Guid riid, uint renderopt, IntPtr lpFormatEtc, IOleClientSite pClientSite, IStorage pStg, [MarshalAs(UnmanagedType.IUnknown)] out object ppvObj);
        [DllImport("ole32.dll")] public static extern int OleLoad(IStorage pStg, ref Guid riid, IOleClientSite pClientSite, [MarshalAs(UnmanagedType.IUnknown)] out object ppvObj);
        [DllImport("ole32.dll")] public static extern int OleSave(IPersistStorage pPS, IStorage pStg, [MarshalAs(UnmanagedType.Bool)] bool fSameAsLoad);
        [DllImport("ole32.dll")] public static extern int OleSetContainedObject([MarshalAs(UnmanagedType.IUnknown)] object pUnknown, [MarshalAs(UnmanagedType.Bool)] bool fContained);
        [DllImport("ole32.dll")] public static extern int OleDraw([MarshalAs(UnmanagedType.IUnknown)] object pUnknown, uint dwAspect, IntPtr hdcDraw, ref RECT lprcBounds);
        [DllImport("ole32.dll")] public static extern int OleRun([MarshalAs(UnmanagedType.IUnknown)] object pUnknown);
        [DllImport("ole32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static extern bool OleIsRunning(IOleObject pObject);
        [DllImport("ole32.dll")] public static extern int OleSetMenuDescriptor(IntPtr holemenu, IntPtr hwndFrame, IntPtr hwndActiveObject, IOleInPlaceFrame lpFrame, IOleInPlaceActiveObject lpActiveObj);
        [DllImport("ole32.dll")] public static extern void ReleaseStgMedium(ref ComTypes.STGMEDIUM pmedium);
        [DllImport("ole32.dll")] public static extern int StgCreateDocfile([MarshalAs(UnmanagedType.LPWStr)] string pwcsName, uint grfMode, uint reserved, out IStorage ppstgOpen);
        [DllImport("ole32.dll")] public static extern int StgOpenStorage([MarshalAs(UnmanagedType.LPWStr)] string pwcsName, IStorage pstgPriority, uint grfMode, IntPtr snbExclude, uint reserved, out IStorage ppstgOpen);

        [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
        [DllImport("user32.dll")] public static extern bool AddClipboardFormatListener(IntPtr hwnd);
        [DllImport("user32.dll")] public static extern bool RemoveClipboardFormatListener(IntPtr hwnd);
        [DllImport("user32.dll")] public static extern IntPtr GetClipboardOwner();
        [DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();
        [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
        [DllImport("user32.dll")] public static extern bool SetMenu(IntPtr hWnd, IntPtr hMenu);
        [DllImport("user32.dll")] public static extern bool DrawMenuBar(IntPtr hWnd);
        [DllImport("user32.dll")] public static extern IntPtr SetParent(IntPtr hWndChild, IntPtr hWndNewParent);
        [DllImport("user32.dll")] public static extern IntPtr GetParent(IntPtr hWnd);
        [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] public static extern IntPtr GetWindowLongPtr(IntPtr hWnd, int nIndex);
        [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")] public static extern IntPtr SetWindowLongPtr(IntPtr hWnd, int nIndex, IntPtr dwNewLong);
        [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
        [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
        [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr hWnd, out RECT lpRect);
        [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr hWnd, ref POINT point);
        [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
        [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr hWnd);
        [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
        [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
        // The taskbar button of a released window (D24): the taskbar does not notice by itself that the window has no
        // owner any more, so a window released in place had no button and could not be found once it was behind ours.
        [ComImport, Guid("56FDF342-FD6D-11d0-958A-006097C9A090"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface ITaskbarList { void HrInit(); void AddTab(IntPtr hwnd); void DeleteTab(IntPtr hwnd); void ActivateTab(IntPtr hwnd); void SetActiveAlt(IntPtr hwnd); }
        [ComImport, Guid("56FDF344-FD6D-11d0-958A-006097C9A090")] class TaskbarListClass { }
        public static bool AddTaskbarButton(IntPtr hwnd)
        {
            try { ITaskbarList t = (ITaskbarList)new TaskbarListClass(); t.HrInit(); t.AddTab(hwnd); return true; }
            catch { return false; }
        }
        // While our own steps run, other programs cannot take the screen (D24: no jumping to Mnova and back).
        [DllImport("user32.dll")] public static extern bool LockSetForegroundWindow(uint uLockCode);
        public const uint LSFW_LOCK = 1, LSFW_UNLOCK = 2;
        [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
        [DllImport("user32.dll")] internal static extern IntPtr SetActiveWindow(IntPtr hWnd);
        internal static void TransferForeground(IntPtr from, IntPtr to)
        {
            if (from == IntPtr.Zero || to == IntPtr.Zero || GetForegroundWindow() != from) return;
            if (SetForegroundWindow(to) && GetForegroundWindow() == to) return;
            uint pid;
            uint fromThread = GetWindowThreadProcessId(from, out pid), toThread = GetWindowThreadProcessId(to, out pid);
            uint current = GetCurrentThreadId();
            uint other = fromThread == current ? toThread : fromThread;
            if (other == 0 || other == current || !AttachThreadInput(current, other, true)) return;
            try
            {
                if (GetForegroundWindow() == from) SetActiveWindow(to);
            }
            finally { AttachThreadInput(current, other, false); }
        }
        [DllImport("user32.dll")] public static extern IntPtr GetFocus();
        [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
        [DllImport("user32.dll")] public static extern IntPtr GetMenu(IntPtr hWnd);
        // keys posted to a program's window (ChemDraw: bring the drawing into view)
        [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
        public const uint WM_CLOSE = 0x0010, WM_KEYDOWN = 0x0100, WM_KEYUP = 0x0101;
        [StructLayout(LayoutKind.Sequential)]
        public struct GUITHREADINFO { public int cbSize; public uint flags; public IntPtr hwndActive, hwndFocus, hwndCapture, hwndMenuOwner, hwndMoveSize, hwndCaret; public RECT rcCaret; }
        [DllImport("user32.dll")] public static extern bool GetGUIThreadInfo(uint idThread, ref GUITHREADINFO info);
        [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr hwnd);
        [DllImport("user32.dll")] public static extern uint GetDpiForSystem();
        [StructLayout(LayoutKind.Sequential)]
        public struct WINDOWPLACEMENT { public int length; public int flags; public int showCmd; public POINT ptMinPosition; public POINT ptMaxPosition; public RECT rcNormalPosition; }
        [DllImport("user32.dll")] public static extern bool GetWindowPlacement(IntPtr hWnd, ref WINDOWPLACEMENT lpwndpl);
        [DllImport("user32.dll")] public static extern bool SetWindowPlacement(IntPtr hWnd, ref WINDOWPLACEMENT lpwndpl);
        public const int GWLP_HWNDPARENT = -8;
        public const long WS_EX_TOPMOST = 0x8L, WS_EX_TOOLWINDOW = 0x80L, WS_EX_LAYERED = 0x80000L, WS_EX_NOACTIVATE = 0x08000000L;
        [DllImport("user32.dll")] public static extern IntPtr GetWindowDpiAwarenessContext(IntPtr hwnd);
        [DllImport("user32.dll")] public static extern int GetAwarenessFromDpiAwarenessContext(IntPtr value);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder lpString, int nMaxCount);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, System.Text.StringBuilder lpClassName, int nMaxCount);
        public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
        [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
        [DllImport("user32.dll")] public static extern bool EnumThreadWindows(uint dwThreadId, EnumWindowsProc lpfn, IntPtr lParam);

        [DllImport("gdi32.dll")] public static extern uint GetEnhMetaFileBits(IntPtr hemf, uint cbBuffer, byte[] lpbBuffer);
        [DllImport("gdi32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr CreateEnhMetaFile(IntPtr hdcRef, string lpFilename, ref RECT lpRect, string lpDescription);
        [DllImport("gdi32.dll")] public static extern IntPtr CloseEnhMetaFile(IntPtr hdc);
        [DllImport("gdi32.dll")] public static extern bool DeleteEnhMetaFile(IntPtr hemf);
        [DllImport("gdi32.dll")] public static extern IntPtr SetEnhMetaFileBits(uint cbBuffer, byte[] lpData);
        [DllImport("ole32.dll")] public static extern void CoFreeUnusedLibraries();

        // ---- added for the product ----
        public static readonly IntPtr HWND_TOP = IntPtr.Zero, HWND_BOTTOM = new IntPtr(1);
        public const int SW_HIDE = 0, SW_SHOWNORMAL = 1, SW_MAXIMIZE = 3, SW_SHOWNOACTIVATE = 4, SW_SHOW = 5, SW_SHOWMINNOACTIVE = 7, SW_RESTORE = 9;

        [StructLayout(LayoutKind.Sequential)] struct STARTUPINFO
        {
            public int cb;
            public IntPtr reserved, desktop, title;
            public uint x, y, width, height, charsX, charsY, fill, flags;
            public ushort show, reservedSize;
            public IntPtr reservedBytes, stdin, stdout, stderr;
        }
        [StructLayout(LayoutKind.Sequential)] struct PROCESS_INFORMATION
        {
            public IntPtr process, thread;
            public uint processId, threadId;
        }
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true, ExactSpelling = true)]
        static extern bool CreateProcessW(string application, StringBuilder command, IntPtr processAttributes, IntPtr threadAttributes,
            bool inheritHandles, uint flags, IntPtr environment, string directory, ref STARTUPINFO startup, out PROCESS_INFORMATION result);
        [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr process, out long creation, out long exit, out long kernel, out long user);
        [DllImport("kernel32.dll", SetLastError = true)] static extern uint ResumeThread(IntPtr thread);

        internal static uint StartWithoutActivation(string executable, string arguments, int show,
            Action<uint, uint, long> started = null, bool waitForLaunchGuard = false)
        {
            const uint useShowWindow = 1;
            const uint createSuspended = 4;
            var startup = new STARTUPINFO { cb = Marshal.SizeOf(typeof(STARTUPINFO)), flags = useShowWindow,
                show = (ushort)show };
            var command = new StringBuilder("\"" + executable + "\" " + arguments);
            PROCESS_INFORMATION result;
            if (!CreateProcessW(executable, command, IntPtr.Zero, IntPtr.Zero, false,
                waitForLaunchGuard ? createSuspended : 0, IntPtr.Zero, null, ref startup, out result))
                throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
            try
            {
                long creation, exit, kernel, user;
                if (started != null && GetProcessTimes(result.process, out creation, out exit, out kernel, out user))
                    started(result.processId, result.threadId, DateTime.FromFileTimeUtc(creation).Ticks);
            }
            finally
            {
                if (waitForLaunchGuard && ResumeThread(result.thread) == uint.MaxValue)
                    Log.Write("tool launch: could not resume process " + result.processId + " (" + Marshal.GetLastWin32Error() + ")");
                CloseSnapshot(result.thread);
                CloseSnapshot(result.process);
            }
            return result.processId;
        }
        public const int WM_DPICHANGED = 0x02E0;
        [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
        [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
        [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int dwProcessId);
        [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
        // running processes by executable name (lighter than Process.GetProcesses, which reads every thread)
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct PROCESSENTRY32W
        {
            public uint dwSize, cntUsage, th32ProcessID; public IntPtr th32DefaultHeapID; public uint th32ModuleID, cntThreads, th32ParentProcessID;
            public int pcPriClassBase; public uint dwFlags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szExeFile;
        }
        [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr CreateToolhelp32Snapshot(uint dwFlags, uint th32ProcessID);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32FirstW(IntPtr hSnapshot, ref PROCESSENTRY32W lppe);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32NextW(IntPtr hSnapshot, ref PROCESSENTRY32W lppe);
        [DllImport("kernel32.dll", EntryPoint = "CloseHandle")] static extern bool CloseSnapshot(IntPtr h);
        // process ids by executable name without ".exe" (case-insensitive); parents (if given) gets each process's parent
        public static Dictionary<string, HashSet<uint>> ProcessesByName(Dictionary<uint, uint> parents)
        {
            Dictionary<string, HashSet<uint>> d = new Dictionary<string, HashSet<uint>>(StringComparer.OrdinalIgnoreCase);
            IntPtr snap = CreateToolhelp32Snapshot(2, 0);   // TH32CS_SNAPPROCESS
            if (snap == IntPtr.Zero || snap == new IntPtr(-1)) return d;
            try
            {
                PROCESSENTRY32W e = new PROCESSENTRY32W(); e.dwSize = (uint)Marshal.SizeOf(typeof(PROCESSENTRY32W));
                for (bool ok = Process32FirstW(snap, ref e); ok; ok = Process32NextW(snap, ref e))
                {
                    string n = e.szExeFile ?? "";
                    if (n.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) n = n.Substring(0, n.Length - 4);
                    HashSet<uint> set; if (!d.TryGetValue(n, out set)) d[n] = set = new HashSet<uint>();
                    set.Add(e.th32ProcessID);
                    if (parents != null) parents[e.th32ProcessID] = e.th32ParentProcessID;
                }
            }
            finally { CloseSnapshot(snap); }
            return d;
        }
        // ---- ESI 0.2 (2026-11-16): window events, showing without waiting, the mouse ----
        // A window shown with ShowWindowAsync / moved with SWP_ASYNCWINDOWPOS does not make our window wait for the other
        // program (ChemDraw took about 2 s to restore itself and our window froze meanwhile, handover 10.1-2).
        [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
        public const uint SWP_ASYNCWINDOWPOS = 0x4000;
        // which window is in front, as it changes (handover 10.1-1: Mnova called up from outside while it is pinned)
        public delegate void WinEventProc(IntPtr hWinEventHook, uint eventType, IntPtr hwnd, int idObject, int idChild, uint dwEventThread, uint dwmsEventTime);
        [DllImport("user32.dll")] public static extern IntPtr SetWinEventHook(uint eventMin, uint eventMax, IntPtr hmodWinEventProc, WinEventProc lpfnWinEventProc, uint idProcess, uint idThread, uint dwFlags);
        [DllImport("user32.dll")] public static extern bool UnhookWinEvent(IntPtr hWinEventHook);
        public const uint EVENT_SYSTEM_FOREGROUND = 0x0003, WINEVENT_OUTOFCONTEXT = 0x0000;
        [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
        [StructLayout(LayoutKind.Sequential)] public struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
        [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);
        internal static uint? LastInputTime()
        {
            var input = new LASTINPUTINFO { cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO)) };
            return GetLastInputInfo(ref input) ? (uint?)input.dwTime : null;
        }
        // milliseconds since the last mouse or keyboard input anywhere (0 when unknown)
        public static uint MsSinceLastInput()
        {
            LASTINPUTINFO li = new LASTINPUTINFO(); li.cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO));
            if (!GetLastInputInfo(ref li)) return 0;
            return unchecked((uint)Environment.TickCount - li.dwTime);
        }
        [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
        public const uint RDW_INVALIDATE = 0x1, RDW_ERASE = 0x4, RDW_ALLCHILDREN = 0x80, RDW_UPDATENOW = 0x100, RDW_FRAME = 0x400;
        [DllImport("user32.dll")] public static extern bool RedrawWindow(IntPtr hWnd, IntPtr lprcUpdate, IntPtr hrgnUpdate, uint flags);
    }
}
