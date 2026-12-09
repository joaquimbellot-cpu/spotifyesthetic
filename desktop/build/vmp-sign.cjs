// Spotify's in-app playback uses Widevine. On Windows and Mac, Widevine also
// wants the app to carry a "VMP" signature from castlabs' free EVS service.
// This runs only when EVS_ACCOUNT_NAME and EVS_PASSWD are set (for example as
// GitHub secrets); otherwise the app is built without it. Linux doesn't need it.
const { execFileSync } = require('node:child_process')

exports.default = async function vmpSign(context) {
  const platform = context.electronPlatformName
  if (platform !== 'darwin' && platform !== 'win32') return
  if (!process.env.EVS_ACCOUNT_NAME || !process.env.EVS_PASSWD) {
    console.log('  • VMP signing skipped (no EVS account set)')
    return
  }
  const py = process.env.EVS_PYTHON || 'python3'
  const run = (args) => execFileSync(py, args, { stdio: 'inherit' })
  run(['-m', 'castlabs_evs.account', 'reauth', '-A', process.env.EVS_ACCOUNT_NAME, '-P', process.env.EVS_PASSWD])
  run(['-m', 'castlabs_evs.vmp', 'sign-pkg', context.appOutDir])
  run(['-m', 'castlabs_evs.vmp', 'verify-pkg', context.appOutDir])
}
