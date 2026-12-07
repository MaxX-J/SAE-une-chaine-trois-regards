# Démarrage du nœud avec la session Windows (backlog D01) : une tâche planifiée lance « npm run noeud »
# à l'ouverture de session ; npm run noeud relance le nœud s'il s'arrête.
#
#   powershell -ExecutionPolicy Bypass -File infra\demarrage-auto.ps1               installer
#   powershell -ExecutionPolicy Bypass -File infra\demarrage-auto.ps1 -Arreter      arrêter le nœud
#   powershell -ExecutionPolicy Bypass -File infra\demarrage-auto.ps1 -Desinstaller arrêter et retirer
#   Start-ScheduledTask -TaskName 'SAE noeud-b'                                     lancer sans attendre
#
# À lancer soi-même, une fois, sur le PC du nœud : le script modifie les tâches planifiées de Windows.
param([switch]$Desinstaller, [switch]$Arreter)

$nom = 'SAE noeud-b'
$depot = Split-Path -Parent $PSScriptRoot

# Arrêter la tâche ne ferme que cmd.exe : le surveillant (npm run noeud) et le nœud restent en vie
# et gardent les ports 8080 et 3000. On ferme donc tout l'arbre, à partir du surveillant de ce dépôt.
function Stop-Noeud {
    Stop-ScheduledTask -TaskName $nom -ErrorAction SilentlyContinue
    $surveillants = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object {
            $_.CommandLine -and $_.CommandLine.Contains($depot) -and $_.CommandLine.Contains('surveiller.ts')
        })
    foreach ($p in $surveillants) { taskkill.exe /PID $p.ProcessId /T /F 2>&1 | Out-Null }
    if ($surveillants.Count) { Write-Output 'Nœud arrêté.' } else { Write-Output 'Aucun nœud ne tournait.' }
}

if ($Arreter -or $Desinstaller) {
    Stop-Noeud
    if ($Desinstaller) {
        Unregister-ScheduledTask -TaskName $nom -Confirm:$false
        Write-Output "Tâche « $nom » retirée."
    }
    return
}

$npm = (Get-Command npm.cmd).Source
$journal = Join-Path $depot 'data\noeud.log'
$action = New-ScheduledTaskAction -Execute 'cmd.exe' `
    -Argument "/c `"`"$npm`" run noeud >> `"$journal`" 2>&1`"" -WorkingDirectory $depot
$declencheur = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$reglages = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName $nom -Action $action -Trigger $declencheur -Settings $reglages -Force | Out-Null
Write-Output "Tâche « $nom » installée : le nœud démarre à l'ouverture de session. Journal : $journal"
