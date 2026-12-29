$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
[Windows.Forms.Application]::EnableVisualStyles()
$assembly=[Reflection.Assembly]::LoadFile((Resolve-Path dist\HoC-Packager.exe).Path)
$type=$assembly.GetType('Packager')
$params=New-Object 'object[]' 1
$params[0]=[string[]]@()
$form=[Activator]::CreateInstance($type,$params)
$flags=[Reflection.BindingFlags]'Instance,NonPublic'
$path=[IO.Path]::GetTempFileName()
try {
  $form.Opacity=0
  $form.ShowInTaskbar=$false
  $form.Show()
  [Windows.Forms.Application]::DoEvents()
  $form.PerformLayout()
  $mods=$type.GetField('mods',$flags).GetValue($form)
  [void]$mods.Items.Add('a.hocpkg')
  $mods.SelectedIndex=$mods.Items.Add('b.hocpkg')
  $type.GetMethod('Shift',$flags).Invoke($form,@(-1))
  $config=$type.GetMethod('Config',$flags)
  $data=$config.Invoke($form,$null) | ConvertFrom-Json
  if (!$data.skip -or !$data.quiet -or !$data.noAuto -or !$data.manage -or $data.onlyMods -or $data.hideManual -or $data.mods[0] -ne 'b.hocpkg') { throw 'defaults' }
  $data.name='Stars'
  $data.skip=$false
  $data | ConvertTo-Json | Set-Content -Encoding UTF8 $path
  $type.GetMethod('Restore',$flags).Invoke($form,@($path))
  $back=$config.Invoke($form,$null) | ConvertFrom-Json
  if ($back.skip -or $back.name -ne 'Stars' -or $back.mods[1] -ne 'a.hocpkg') { throw 'restore' }
  if ($env:PACK_CAPTURE) {
    $bitmap=New-Object Drawing.Bitmap $form.Width,$form.Height
    $form.DrawToBitmap($bitmap,(New-Object Drawing.Rectangle 0,0,$form.Width,$form.Height))
    $bitmap.Save($env:PACK_CAPTURE,[Drawing.Imaging.ImageFormat]::Png)
    $bitmap.Dispose()
  }
} finally {
  $form.Dispose()
  Remove-Item -LiteralPath $path
}
