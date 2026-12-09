#!/bin/zsh
set -eu
set -o pipefail
cd -- "${0:A:h}"
if [[ -z "${LARK_APP_ID:-}" ]]; then
  read -r 'LARK_APP_ID?Lark App ID: '
fi
export LARK_APP_ID
print 'Enter the App Secret from Credentials & Basic Info in your Lark Developer Console.'
read -rs 'secret?App Secret (hidden): '
print
print -rn -- "$secret" | node ./lark-app.cjs store
unset secret
exec node ./lark-app.cjs login
