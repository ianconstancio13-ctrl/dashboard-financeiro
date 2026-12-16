# Desenha um "print" sintético no layout da fatura do app Porto (1440 x 3120),
# com lojas e valores inventados, para testar o OCR sem dados reais.
param([string]$Saida, [switch]$Escuro)
Add-Type -AssemblyName System.Drawing
$W = 1440; $H = 3120
$bmp = New-Object System.Drawing.Bitmap $W, $H
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
$fundo = if ($Escuro) { [System.Drawing.Color]::FromArgb(18, 18, 20) } else { [System.Drawing.Color]::White }
$cor = if ($Escuro) { [System.Drawing.Color]::FromArgb(235, 235, 235) } else { [System.Drawing.Color]::FromArgb(30, 30, 30) }
$cinza = [System.Drawing.Color]::FromArgb(120, 120, 120)
$g.Clear($fundo)
$f = New-Object System.Drawing.Font('Segoe UI', 30)
$fb = New-Object System.Drawing.Font('Segoe UI', 30, [System.Drawing.FontStyle]::Bold)
$fg = New-Object System.Drawing.Font('Segoe UI', 54, [System.Drawing.FontStyle]::Bold)
$fp = New-Object System.Drawing.Font('Segoe UI', 24)
$b = New-Object System.Drawing.SolidBrush $cor
$bc = New-Object System.Drawing.SolidBrush $cinza
$dir = New-Object System.Drawing.StringFormat; $dir.Alignment = [System.Drawing.StringAlignment]::Far
function T($txt, $fonte, $pincel, $x, $y) { $g.DrawString($txt, $fonte, $pincel, [float]$x, [float]$y) }
function TD($txt, $fonte, $pincel, $xd, $y) { $g.DrawString($txt, $fonte, $pincel, (New-Object System.Drawing.RectangleF(0, [float]$y, [float]$xd, 120)), $dir) }

T 'Suas faturas' $fb $b 195 260
T 'Gold | Final 9911' $f $b 195 480
T 'fatura aberta' $f $bc 172 700
T 'R$ 1.234,56' $fg $b 165 790
T 'VENCIMENTO EM 28 OUT' $fp $bc 172 950
T 'Cartão 9911' $fb $b 90 1200
TD 'Subtotal' $f $bc 1350 1200
TD 'R$ 1.234,56' $fb $b 1350 1262
$itens = @(
  @('18', 'OUT', 'PADARIA TESTE ALFA SAO PAULO BR', '', 'R$ 23,90', ''),
  @('15', 'OUT', 'FARMACIA EXEMPLO BETA SAO PAULO', 'BR', 'R$ 187,30', 'Parcela 1 de 3'),
  @('12', 'OUT', 'MERCADO FICTICIO GAMA OSASCO BR', '', 'R$ 412,37', ''),
  @('03', 'AGO', 'LOJA DEMO DELTA SAO PAULO BR', '', 'R$ 150,00', 'Parcela 3 de 6'),
  @('22', 'SET', 'Pagamento', 'Recebemos seu pagamento. Obrigado!', '-R$ 980,00', ''),
  @('21', 'SET', 'POSTO SIMULADO EPSILON SAO PAULO', 'BR', 'R$ 460,99', '')
)
$y = 1500
foreach ($i in $itens) {
  T $i[0] $fb $b 90 $y
  T $i[1] $fp $bc 92 ($y + 70)
  T $i[2] $f $b 244 $y
  if ($i[3]) { T $i[3] $f $bc 244 ($y + 66) }
  TD $i[4] $fb $b 1350 $y
  if ($i[5]) { TD $i[5] $fp $bc 1350 ($y + 88) }
  $y += 300
}
$bmp.Save($Saida, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
"ok $Saida"
