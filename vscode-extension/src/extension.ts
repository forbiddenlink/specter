import { exec } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import * as vscode from 'vscode'

const execAsync = promisify(exec)

let statusBarItem: vscode.StatusBarItem
let outputChannel: vscode.OutputChannel

export function activate(context: vscode.ExtensionContext) {
  outputChannel = vscode.window.createOutputChannel('Specter')

  // Create status bar item
  statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100)
  statusBarItem.command = 'specter.health'
  statusBarItem.tooltip = 'Click to show Specter health details'
  context.subscriptions.push(statusBarItem)

  // Register commands
  context.subscriptions.push(
    vscode.commands.registerCommand('specter.health', showHealth),
    vscode.commands.registerCommand('specter.morning', showMorningBriefing),
    vscode.commands.registerCommand('specter.scan', scanCodebase)
  )

  // Initial health check
  updateStatusBar()

  // Refresh health every 5 minutes
  const interval = setInterval(updateStatusBar, 5 * 60 * 1000)
  context.subscriptions.push({ dispose: () => clearInterval(interval) })
}

// Specter allows one scan at a time, so commands wait for each other
let lastCommand: Promise<unknown> = Promise.resolve()

function runSpecterCommand(command: string): Promise<string> {
  const result = lastCommand.then(() => execSpecter(command))
  lastCommand = result.catch(() => undefined)
  return result
}

async function execSpecter(command: string): Promise<string> {
  const workspaceFolder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
  if (!workspaceFolder) {
    throw new Error('No workspace folder open')
  }

  try {
    const { stdout, stderr } = await execAsync(`specter ${command}`, {
      cwd: workspaceFolder,
    })
    return command.endsWith('--json') ? stdout : stdout + stderr
  } catch (error: unknown) {
    const err = error as { stderr?: string; message?: string }
    throw new Error(err.stderr || err.message || 'Unknown error')
  }
}

async function updateStatusBar() {
  try {
    // Without a graph, the health command would scan the whole project unasked
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
    if (!folder || !existsSync(join(folder, '.specter', 'graph.json'))) throw new Error('No scan')

    const output = await runSpecterCommand('health --json')
    const score: unknown = JSON.parse(output).data?.healthScore
    if (typeof score !== 'number') throw new Error('No health score')

    statusBarItem.text = `$(ghost) Health: ${score}`
    statusBarItem.backgroundColor = undefined

    if (score < 50) {
      statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.errorBackground')
    } else if (score < 75) {
      statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground')
    }

    statusBarItem.show()
  } catch {
    statusBarItem.text = '$(ghost) Specter'
    statusBarItem.backgroundColor = undefined
    statusBarItem.show()
  }
}

async function showHealth() {
  outputChannel.clear()
  outputChannel.show()
  outputChannel.appendLine('Running Specter health check...\n')

  try {
    const output = await runSpecterCommand('health')
    outputChannel.appendLine(output)
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    outputChannel.appendLine(`Error: ${message}`)
    vscode.window.showErrorMessage(`Specter health check failed: ${message}`)
  }
}

async function showMorningBriefing() {
  outputChannel.clear()
  outputChannel.show()
  outputChannel.appendLine('Getting morning briefing...\n')

  try {
    const output = await runSpecterCommand('morning')
    outputChannel.appendLine(output)
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    outputChannel.appendLine(`Error: ${message}`)
    vscode.window.showErrorMessage(`Specter morning briefing failed: ${message}`)
  }
}

async function scanCodebase() {
  outputChannel.clear()
  outputChannel.show()
  outputChannel.appendLine('Scanning codebase...\n')

  try {
    const output = await runSpecterCommand('scan')
    outputChannel.appendLine(output)
    await updateStatusBar()
    vscode.window.showInformationMessage('Specter scan complete!')
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    outputChannel.appendLine(`Error: ${message}`)
    vscode.window.showErrorMessage(`Specter scan failed: ${message}`)
  }
}

export function deactivate() {
  if (statusBarItem) {
    statusBarItem.dispose()
  }
  if (outputChannel) {
    outputChannel.dispose()
  }
}
