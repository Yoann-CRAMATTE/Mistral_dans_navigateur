#!/bin/bash
# Installe l'hôte natif Vibe Browser pour Chrome, Edge et Brave (macOS, prototype).
# Usage : ./install-native-host.sh <ID_DE_L_EXTENSION>
# L'identifiant est affiché dans chrome://extensions une fois l'extension chargée (mode développeur).
set -euo pipefail

EXT_ID="${1:?Usage : install-native-host.sh <ID_DE_L_EXTENSION>}"
DIR="$(cd "$(dirname "$0")" && pwd)"
HOST_NAME="com.europasoft.vibe_browser"

NODE_BIN="$(command -v node || true)"
[ -n "$NODE_BIN" ] || { echo "Node.js introuvable : installez-le puis réessayez." >&2; exit 1; }

# Chrome lance l'hôte avec un environnement minimal : on passe par un lanceur au chemin absolu.
LAUNCHER="$DIR/vibe-host-launch.sh"
printf '#!/bin/bash\nexec "%s" "%s/vibe-host.mjs"\n' "$NODE_BIN" "$DIR" > "$LAUNCHER"
chmod +x "$LAUNCHER"

MANIFEST=$(cat <<EOF
{
  "name": "$HOST_NAME",
  "description": "Vibe Browser : relais vers Mistral Vibe (vibe-acp)",
  "path": "$LAUNCHER",
  "type": "stdio",
  "allowed_origins": ["chrome-extension://$EXT_ID/"]
}
EOF
)

INSTALLED=0
for BASE in "$HOME/Library/Application Support/Google/Chrome" "$HOME/Library/Application Support/Microsoft Edge" "$HOME/Library/Application Support/BraveSoftware/Brave-Browser"; do
  if [ -d "$BASE" ]; then
    mkdir -p "$BASE/NativeMessagingHosts"
    printf '%s\n' "$MANIFEST" > "$BASE/NativeMessagingHosts/$HOST_NAME.json"
    echo "Installé : $BASE/NativeMessagingHosts/$HOST_NAME.json"
    INSTALLED=1
  fi
done
[ "$INSTALLED" -eq 1 ] || { echo "Ni Chrome, ni Edge, ni Brave trouvés." >&2; exit 1; }
echo "Terminé. Redémarrez le navigateur (Chrome, Edge ou Brave) avant de tester."
