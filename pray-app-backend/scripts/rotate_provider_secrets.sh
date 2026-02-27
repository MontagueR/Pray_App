#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage:
  ./scripts/rotate_provider_secrets.sh --repo <owner/repo> --env <environment> [--dry-run]

Description:
  Rotates notification provider secrets in GitHub environment secrets via gh CLI.

Required environment variables:
  APNS_TEAM_ID
  APNS_KEY_ID
  APNS_BUNDLE_ID
  APNS_PRIVATE_KEY
  TWILIO_ACCOUNT_SID
  TWILIO_AUTH_TOKEN
  (TWILIO_MESSAGING_SERVICE_SID or TWILIO_FROM_NUMBER)

Optional environment variables:
  APNS_USE_SANDBOX
  TWILIO_MESSAGING_SERVICE_SID
  TWILIO_FROM_NUMBER
EOF
}

REPO=""
ENVIRONMENT=""
DRY_RUN="false"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --repo)
      REPO="${2:-}"
      shift 2
      ;;
    --env)
      ENVIRONMENT="${2:-}"
      shift 2
      ;;
    --dry-run)
      DRY_RUN="true"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown arg: $1"
      usage
      exit 1
      ;;
  esac
done

if [[ -z "$REPO" || -z "$ENVIRONMENT" ]]; then
  echo "Missing required arguments."
  usage
  exit 1
fi

required_vars=(
  APNS_TEAM_ID
  APNS_KEY_ID
  APNS_BUNDLE_ID
  APNS_PRIVATE_KEY
  TWILIO_ACCOUNT_SID
  TWILIO_AUTH_TOKEN
)

for var in "${required_vars[@]}"; do
  if [[ -z "${!var:-}" ]]; then
    echo "Missing required env var: $var"
    exit 1
  fi
done

if [[ -z "${TWILIO_MESSAGING_SERVICE_SID:-}" && -z "${TWILIO_FROM_NUMBER:-}" ]]; then
  echo "Set TWILIO_MESSAGING_SERVICE_SID or TWILIO_FROM_NUMBER."
  exit 1
fi

if [[ "$DRY_RUN" != "true" ]]; then
  command -v gh >/dev/null 2>&1 || {
    echo "gh CLI is required for non-dry-run mode."
    exit 1
  }
fi

set_secret() {
  local key="$1"
  local value="$2"

  if [[ "$DRY_RUN" == "true" ]]; then
    echo "[dry-run] would set ${key} for ${REPO}/${ENVIRONMENT}"
    return
  fi

  printf '%s' "$value" | gh secret set "$key" --repo "$REPO" --env "$ENVIRONMENT" --body -
  echo "set ${key}"
}

set_secret CLOUD_APNS_TEAM_ID "${APNS_TEAM_ID}"
set_secret CLOUD_APNS_KEY_ID "${APNS_KEY_ID}"
set_secret CLOUD_APNS_BUNDLE_ID "${APNS_BUNDLE_ID}"
set_secret CLOUD_APNS_PRIVATE_KEY "${APNS_PRIVATE_KEY}"
set_secret CLOUD_APNS_USE_SANDBOX "${APNS_USE_SANDBOX:-true}"

set_secret CLOUD_TWILIO_ACCOUNT_SID "${TWILIO_ACCOUNT_SID}"
set_secret CLOUD_TWILIO_AUTH_TOKEN "${TWILIO_AUTH_TOKEN}"

if [[ -n "${TWILIO_MESSAGING_SERVICE_SID:-}" ]]; then
  set_secret CLOUD_TWILIO_MESSAGING_SERVICE_SID "${TWILIO_MESSAGING_SERVICE_SID}"
fi
if [[ -n "${TWILIO_FROM_NUMBER:-}" ]]; then
  set_secret CLOUD_TWILIO_FROM_NUMBER "${TWILIO_FROM_NUMBER}"
fi

echo "Provider secret rotation completed."
