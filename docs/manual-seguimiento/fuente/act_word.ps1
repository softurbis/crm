param([string]$docx, [string]$pdf)
$w = New-Object -ComObject Word.Application
$w.Visible = $false
$w.DisplayAlerts = 0
try {
  $d = $w.Documents.Open($docx, $false, $false)
  if ($d.TablesOfContents.Count -gt 0) { $d.TablesOfContents.Item(1).Update() }
  $d.Save()
  $d.ExportAsFixedFormat($pdf, 17)
  $d.Close($false)
} finally { $w.Quit() }
