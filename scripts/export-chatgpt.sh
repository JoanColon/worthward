#!/usr/bin/env bash
# Exporta el working tree actual (incluidos cambios sin commit) a ~/Downloads/Worthward-ChatGPT.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
DEST="${HOME}/Downloads/Worthward-ChatGPT"
cd "$ROOT"

# Patrones excluidos en cualquier nivel (node_modules, secretos, logs, cachés, artefactos, datos reales).
EXCLUDES=(
  '*/node_modules/*' 'node_modules/*'
  '*/.git/*' '*/.firebase/*' '*/.quasar/*' '*/dist/*' '*/coverage/*' '*/.cache/*' '*/.vite*/*' '*/.vite-ssg-temp/*'
  '*/.DS_Store' '.DS_Store' '*.log' '*.log.*' '*.tmp' '*.temp' '*.swp' '*~'
  '*.bak' '*.backup' '*.orig' '*.old' '*/backups/*' '*/backup/*'
  '*.env' '.env' '.env.*' '*/.env' '*/.env.*'
  '*.pem' '*.key' '*.p12' '*.pfx' '*.keystore' '*.jks'
  '*serviceAccount*' '*service-account*' '*credential*' '*secret*' '*.token'
  '*/.runtimeconfig.json' '*/data/real/*' '*/real-data/*' '*.ndjson' '*.sqlite' '*.sqlite3'
  '*.zip' '*.tgz' '*.tar.gz' '*.tsbuildinfo'
)

TMP="$(mktemp -d "${TMPDIR:-/tmp}/worthward-export.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
STAGE="$TMP/stage"
OUT="$TMP/out"
mkdir -p "$STAGE" "$OUT"

# Copia un directorio sin seguir enlaces simbólicos y aplicando exclusiones.
stage_dir() {
  local dir="$1"
  [ -d "$dir" ] || { echo "Falta el directorio $dir" >&2; exit 1; }
  find "$dir" -type f ! -type l -print0 | while IFS= read -r -d '' f; do
    local skip=0 pat
    for pat in "${EXCLUDES[@]}"; do
      # shellcheck disable=SC2254
      case "$f" in $pat | */$pat) skip=1; break ;; esac
    done
    # Excepción: lockfile de functions se conserva (no coincide con ningún patrón anterior).
    [ "$skip" -eq 1 ] && continue
    mkdir -p "$STAGE/$(dirname "$f")"
    cp -p "$f" "$STAGE/$f"
  done
}

for d in src functions landing test docs; do
  rm -rf "$STAGE"; mkdir -p "$STAGE"
  stage_dir "$d"
  (cd "$STAGE" && zip -q -r -X "$OUT/$d.zip" "$d")
done

for f in firestore.rules firestore.indexes.json AGENTS.md README.md package.json; do
  [ -f "$f" ] && [ ! -L "$f" ] || { echo "Falta el archivo $f" >&2; exit 1; }
  cp -p "$f" "$OUT/$f"
done

# Validación de los ZIP.
fail=0
for d in src functions landing test docs; do
  z="$OUT/$d.zip"
  unzip -tq "$z" >/dev/null || { echo "ZIP corrupto: $z" >&2; fail=1; continue; }
  listing="$(unzip -Z1 "$z")"
  if grep -Eq '(^|/)node_modules(/|$)' <<<"$listing"; then echo "ERROR: $d.zip contiene node_modules" >&2; fail=1; fi
  if grep -Eiq '(^|/)\.env|\.pem$|\.key$|serviceaccount|service-account|credential|secret|\.log$|\.DS_Store|\.bak$|(^|/)(dist|\.firebase|\.quasar)/' <<<"$listing"; then
    echo "ERROR: $d.zip contiene archivos sensibles o temporales:" >&2
    grep -Ei '(^|/)\.env|\.pem$|\.key$|serviceaccount|service-account|credential|secret|\.log$|\.DS_Store|\.bak$|(^|/)(dist|\.firebase|\.quasar)/' <<<"$listing" >&2
    fail=1
  fi
  [ -n "$listing" ] || { echo "ERROR: $d.zip vacío" >&2; fail=1; }
done
fn_listing="$(unzip -Z1 "$OUT/functions.zip")"
for need in functions/package.json functions/package-lock.json; do
  grep -qxF "$need" <<<"$fn_listing" || { echo "ERROR: functions.zip no contiene $need" >&2; fail=1; }
done
[ "$fail" -eq 0 ] || { echo "Exportación abortada; destino sin cambios." >&2; exit 1; }

# Sustituye las exportaciones anteriores solo tras validar.
mkdir -p "$DEST"
rm -rf "${DEST:?}"/*
cp -p "$OUT"/* "$DEST"/

echo "Exportación completada en $DEST:"
ls -lh "$DEST"
for d in src functions landing test docs; do printf '%s.zip: %s archivos\n' "$d" "$(unzip -Z1 "$DEST/$d.zip" | grep -vc '/$')"; done

if [ "$(uname)" = "Darwin" ] && [ -z "${NO_OPEN:-}" ]; then open "$DEST"; fi
