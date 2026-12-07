# Démarrage du nœud avec la session Windows (backlog D01) : une tâche planifiée lance « npm run noeud »
# à l'ouverture de session ; npm run noeud relance le nœud s'il s'arrête.
#
#   powershell -ExecutionPolicy Bypass -File infra\demarrage-auto.ps1               installer
#   powershell -ExecutionPolicy Bypass -File infra\demarrage-auto.ps1 -Desinstaller retirer
#
# À lancer soi-même, une fois, sur le PC du nœud : le script modifie les tâches planifiées de Windows.
param([switch]$Desinstaller)

$nom = 'SAE noeud-b'
if ($Desinstaller) {
    Unregister-ScheduledTask -TaskName $nom -Confirm:$false
    Write-Output "Tâche « $nom » retirée."
    return
}

$depot = Split-Path -Parent $PSScriptRoot
$npm = (Get-Command npm.cmd).Source
$journal = Join-Path $depot 'data\noeud.log'
$action = New-ScheduledTaskAction -Execute 'cmd.exe' `
    -Argument "/c `"`"$npm`" run noeud >> `"$journal`" 2>&1`"" -WorkingDirectory $depot
$declencheur = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$reglages = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName $nom -Action $action -Trigger $declencheur -Settings $reglages -Force | Out-Null
Write-Output "Tâche « $nom » installée : le nœud démarre à l'ouverture de session. Journal : $journal"
