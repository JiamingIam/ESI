param([switch]$WithWord)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$work = Join-Path $root ('work\word-roundtrip-' + [Guid]::NewGuid().ToString('N'))
New-Item $work -ItemType Directory | Out-Null
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$test = Join-Path $work 'ExportTest.exe'
$refs = @('System.Windows.Forms.dll','System.Drawing.dll','System.Web.Extensions.dll','System.Core.dll','System.IO.Compression.dll','System.Xml.dll')
$refs += @('Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll') | ForEach-Object { Join-Path $root "third_party\webview2\$_" }
& $csc /nologo /platform:x64 /codepage:65001 "/out:$test" /main:ResearchWorkspace.ExportTest "/recurse:$root\src\*.cs" ($refs | ForEach-Object { "/r:$_" }) (Join-Path $PSScriptRoot '*.cs')
if ($LASTEXITCODE) { throw 'Test compilation failed.' }
Copy-Item -LiteralPath (Join-Path $root 'src\ESI.exe.config') -Destination ($test + '.config')

Set-Content (Join-Path $work 'project.json') '{"format":"research-workspace-project/2","document":"report.md","header":"ESI round trip","pageNumbers":"S"}'
Set-Content (Join-Path $work 'report.md') '# ESI round trip'
$model = Join-Path $work 'model.json'
Set-Content $model @'
{"version":1,"lang":"en","blocks":[{"t":"p","runs":[{"text":"body link","link":"https://example.org/body"},{"text":" reviewing","comments":["Review (2026-11-17): Parent review\nAuthor (2026-11-17): Reply to review"]},{"fn":"a"},{"text":" and a final note"},{"fn":"esi-endnote-1"}]}],"footnotes":{"a":[{"text":"source link","link":"https://example.org/foot"},{"br":1},{"text":"second note line"},{"br":1},{"text":"1. soft break sample"},{"paragraphBreak":1},{"text":"- paragraph sample"}],"esi-endnote-1":[{"text":"appendix link","link":"https://example.org/end"}]}}
'@
function Invoke-Test {
    & $test @args
    if ($LASTEXITCODE) { throw "ESI test failed ($LASTEXITCODE)." }
}
function Assert($condition, [string]$label) {
    if (!$condition) { throw "FAIL $label" }
    Write-Output "PASS $label"
}
$docx = Join-Path $work 'roundtrip.docx'
$back = Join-Path $work 'back.md'
Invoke-Test $work --raw-data
Invoke-Test $work --review-regressions
Invoke-Test $work $model $docx
Invoke-Test $work --read $docx $back
$customModel = Join-Path $work 'custom-caption.json'
$customWord = Join-Path $work 'custom-caption.docx'
$customBack = Join-Path $work 'custom-caption.md'
Set-Content -Encoding UTF8 $customModel '{"version":1,"blocks":[{"t":"caption","seriesTag":"series LC-MS","seq":"ESI_LCMS_123","before":[{"text":"LC-MS "}],"num":[{"text":"1"}],"after":[{"text":". Sample"}]},{"t":"caption","seriesTag":"table Results","seq":"Results","special":true,"before":[{"text":"Results "}],"num":[{"text":"X"}],"after":[{"text":". Yield"}]}]}'
Invoke-Test $work $customModel $customWord
Invoke-Test $work --read $customWord $customBack
$customText = Get-Content -Encoding UTF8 -Raw $customBack
Assert ($customText.Contains('LC-MS 1. Sample<!-- rw-caption-series LC-MS -->') -and $customText.Contains('Results X. Yield<!-- rw-caption-table Results -->')) 'custom figure and table series, including a pending placeholder, survive a Word round trip'
$md = Get-Content -Raw $back
Assert ($md.Contains('[^a]: [source link](https://example.org/foot)')) 'footnote label and link survive'
Assert ($md -match '\n    second note line') 'a line break keeps the continuation inside the footnote'
Assert ($md -match '\n    1\\\. soft break sample') 'a list-shaped continuation after a Word line break remains literal'
Assert ($md -match '\n    \n    \\- paragraph sample') 'a distinct Word note paragraph stays separate from an inline line break'
Assert ($md.Contains('[^esi-endnote-1]: [appendix link](https://example.org/end)')) 'endnote label and link survive'
Assert ($md.Contains('[body link](https://example.org/body)')) 'body link survives'
Assert ($md.Contains('Reply to review')) 'threaded comment survives'
if (!$WithWord) { return }

if (Get-Process WINWORD -ErrorAction SilentlyContinue) { throw 'A Word process is already open.' }
$word = $null
$doc = $null
$resaved = Join-Path $work 'roundtrip-continued.docx'
$compatible = Join-Path $work 'review-regressions\picture-first.docx'
$normalized = Join-Path $work 'picture-normalized.docx'
$aliasSource = Join-Path $work 'review-regressions\picture-alias-inline.docx'
$aliasResaved = Join-Path $work 'picture-alias-inline-resaved.docx'
$compatibleNotes = Join-Path $work 'review-regressions\compatible-notes.docx'
$normalizedNotes = Join-Path $work 'notes-normalized.docx'
$autoWord = Join-Path $work 'review-regressions\Companion project\Companion project (ESI 2).docx'
$autoReview = Join-Path (Split-Path -Parent $autoWord) 'automatic-review.docx'
function New-TestWord {
    $word = New-Object -ComObject Word.Application
    $word.Visible = $false
    $word.DisplayAlerts = 0
    $word.AutomationSecurity = 3
    return $word
}
try {
    $word = New-TestWord
    $doc = $word.Documents.Open($autoWord, $false, $false, $false)
    Assert ($doc.Content.Text.Contains('Final text with Word still open.') -and $doc.InlineShapes.Count -eq 1 -and $doc.Shapes.Count -eq 1) 'installed Word opens the generated copy and displays the spectrum and its structure'
    $null = $doc.Range(0, 0).InsertBefore('Word edited the automatic copy. ')
    $doc.SaveAs2($autoReview, 16)
    $doc.Close(0)
    $doc = $null
    $doc = $word.Documents.Open($docx, $false, $false, $false)
    Assert ($doc.Footnotes.Count -eq 1 -and $doc.Endnotes.Count -eq 1) 'Word opens both note types'
    Assert ($doc.Comments.Count -ge 1) 'Word opens ESI comments'
    $null = $doc.Footnotes.Add($doc.Range(0, 0), [Type]::Missing, ('New Word footnote' + [char]13 + '- control sample'))
    $null = $doc.Endnotes.Add($doc.Range(0, 0), [Type]::Missing, 'New Word endnote')
    $null = $doc.Comments.Add($doc.Range(2, 7), 'New Word review')
    $doc.TrackRevisions = $true
    $null = $doc.Range(2, 2).InsertBefore('Word tracked insertion ')
    Assert ($doc.Revisions.Count -gt 0) 'Word records a tracked change'
    $image = Join-Path $root 'tests\web\fig.png'
    $selection = $word.Selection
    $null = $selection.EndKey(6) # wdStory
    $null = $selection.InlineShapes.AddPicture($image, $false, $true)
    Assert ($doc.InlineShapes.Count -eq 1) 'Word inserts an inline picture'
    $doc.Save()
    $doc.TrackRevisions = $false
    $doc.Range($doc.Content.End - 1, $doc.Content.End - 1).InsertBefore(' An unrelated body edit.')
    $doc.SaveAs2($resaved)
    $doc.Close(0)
    $doc = $null
    $doc = $word.Documents.Open($compatible, $false, $true, $false)
    $doc.SaveAs2($normalized, 16)
    $doc.Close(0)
    $doc = $null
    $doc = $word.Documents.Open($aliasSource, $false, $false, $false)
    Assert ($doc.InlineShapes.Count -eq 2) 'Word opens both the standalone drawing and the drawing beside the caption'
    $doc.Range($doc.Content.End - 1, $doc.Content.End - 1).InsertBefore(' Word edited the caption.')
    $doc.SaveAs2($aliasResaved, 16)
} finally {
    if ($null -ne $doc) { $doc.Close(0) }
    if ($null -ne $word) { $word.Quit(0) }
}
$autoText = Join-Path $work 'auto-reviewed.md'
Invoke-Test (Split-Path -Parent $autoWord) --read $autoReview $autoText
Assert ((Get-Content -Raw -LiteralPath $autoText).Contains('Word edited the automatic copy.')) 'changes saved in Word read back from an automatic copy'
$word = $null
$doc = $null
try {
    $word = New-TestWord
    $doc = $word.Documents.Open($compatibleNotes, $false, $true, $false)
    $doc.SaveAs2($normalizedNotes, 16)
} finally {
    if ($null -ne $doc) { $doc.Close(0) }
    if ($null -ne $word) { $word.Quit(0) }
}
Invoke-Test $work --read $docx $back
$md = Get-Content -Raw $back
Assert ($md.Contains('[^a]: [source link](https://example.org/foot)')) 'existing footnote keeps label after Word adds a new one first'
Assert ($md.Contains('[^esi-endnote-1]: [appendix link](https://example.org/end)')) 'existing endnote keeps label after Word adds a new one first'
Assert ($md.Contains('New Word footnote') -and $md.Contains('New Word endnote')) 'Word-created notes import'
Assert ($md -match '\n    \\- control sample') 'a Word note paragraph starting with a hyphen imports as literal text'
Assert ($md.Contains('Word tracked insertion') -and $md.Contains('New Word review')) 'Word revision and comment import'
Assert ($md -match '\[<mark[^>]*>body link</mark>\]\(https://example.org/body\)') 'Word preserves an annotated hyperlink as a field and ESI imports both'
$afterResave = Join-Path $work 'continued.md'
Invoke-Test $work --read $resaved $afterResave
$pattern = '(?m)^\[\^(esi-word-(?:footnote|endnote)-[a-f0-9]{64}-[1-9][0-9]*)(?:-ref-[a-f0-9]{64})?(?:-site-[a-f0-9]{64})?(?:-slot-[a-f0-9]{64})?\]: New Word '
$beforeLabels = @([regex]::Matches($md, $pattern) | ForEach-Object { $_.Groups[1].Value })
$afterLabels = @([regex]::Matches((Get-Content -Raw $afterResave), $pattern) | ForEach-Object { $_.Groups[1].Value })
Assert ($beforeLabels.Count -eq 2 -and ($beforeLabels -join ',') -eq ($afterLabels -join ',')) 'Word resave with unrelated edits preserves imported note identities'
$picturePattern = 'esi-word-picture-[a-f0-9]{64}'
$beforePicture = [regex]::Match($md, $picturePattern)
$afterPicture = [regex]::Match((Get-Content -Raw $afterResave), $picturePattern)
Assert ($beforePicture.Success -and $afterPicture.Value -eq $beforePicture.Value) 'Word resave with unrelated edits preserves the inserted picture identity'
$beforeNormalization = Join-Path $work 'picture-before-normalization.md'
$afterNormalization = Join-Path $work 'picture-after-normalization.md'
Invoke-Test $work --read $compatible $beforeNormalization
Invoke-Test $work --read $normalized $afterNormalization
$drawingPattern = 'esi-word-picture-(?<origin>[a-f0-9]{64})(?:-drawing-(?<drawing>[a-f0-9]{64})(?:-fallback)?)?'
function Read-DrawingAliases($markdownPath) {
  [regex]::Matches((Get-Content -Raw $markdownPath), $drawingPattern) | ForEach-Object {
    if ($_.Groups['drawing'].Success) { $_.Groups['drawing'].Value } else { $_.Groups['origin'].Value }
  }
}
$drawingIdsBefore = @(Read-DrawingAliases $beforeNormalization)
$drawingIdsAfter = @(Read-DrawingAliases $afterNormalization)
Assert ($drawingIdsBefore.Count -eq 2 -and $drawingIdsBefore[0] -ne $drawingIdsBefore[1] -and
    ($drawingIdsBefore -join ',') -eq ($drawingIdsAfter -join ',')) 'Word normalization retains the two distinct drawing identities'
$aliasBefore = Join-Path $work 'picture-alias-before.md'
$aliasAfter = Join-Path $work 'picture-alias-after.md'
Invoke-Test $work --read $aliasSource $aliasBefore
Invoke-Test $work --read $aliasResaved $aliasAfter
$aliasIds = @(Read-DrawingAliases $aliasBefore)
Assert ($aliasIds.Count -eq 2 -and ($aliasIds -join ',') -eq (@(Read-DrawingAliases $aliasAfter) -join ',') -and
    (Get-Content -Raw $aliasAfter).Contains('Word edited the caption.')) 'Word keeps both export identities during a caption edit and resave'
$notesBeforeNormalization = Join-Path $work 'notes-before-normalization.md'
$notesAfterNormalization = Join-Path $work 'notes-after-normalization.md'
Invoke-Test $work --read $compatibleNotes $notesBeforeNormalization
Invoke-Test $work --read $normalizedNotes $notesAfterNormalization
$notePattern = '(?m)^\[\^esi-word-(?<kind>footnote|endnote)-(?<origin>[a-f0-9]{64})-(?<number>[1-9][0-9]*)(?:-ref-(?<reference>[a-f0-9]{64}))?(?:-site-[a-f0-9]{64})?(?:-slot-[a-f0-9]{64})?\]:'
$compatibleIds = @([regex]::Matches((Get-Content -Raw $notesBeforeNormalization), $notePattern) | ForEach-Object { $_.Groups['origin'].Value })
$normalizedIds = @([regex]::Matches((Get-Content -Raw $notesAfterNormalization), $notePattern) | ForEach-Object {
    if ($_.Groups['reference'].Success) { $_.Groups['reference'].Value } else { $_.Groups['origin'].Value }
})
Assert ($compatibleIds.Count -eq 2 -and ($compatibleIds -join ',') -eq ($normalizedIds -join ',')) 'Word normalization retains compatible footnote and endnote reference identities'
Invoke-Test $work --read (Join-Path $work 'review-regressions\compatible-notes-shifted.docx') (Join-Path $work 'notes-shifted-duplicate-paragraph.md')
$pdf = Join-Path $work 'roundtrip.pdf'
Invoke-Test $work --word $docx $pdf
Assert ((Test-Path $pdf) -and ([IO.File]::ReadAllBytes($pdf)[0..3] -join ',') -eq '37,80,68,70') 'production Word automation generates a PDF'
Write-Output "Artifacts in $work"
