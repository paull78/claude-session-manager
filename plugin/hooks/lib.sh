#!/usr/bin/env bash
# Shared library functions for session-manager hooks

# Escape a string for embedding in JSON (fast bash parameter substitution).
escape_for_json() {
  local s="$1"
  s="${s//\\/\\\\}"
  s="${s//\"/\\\"}"
  s="${s//$'\n'/\\n}"
  s="${s//$'\r'/\\r}"
  s="${s//$'\t'/\\t}"
  printf '%s' "$s"
}

# Emit SessionStart context JSON, detecting platform for the right field name.
emit_context() {
  local context="$1"
  if [ -z "$context" ]; then
    printf '{}\n'
    return
  fi
  local escaped
  escaped=$(escape_for_json "$context")
  if [ -n "${CURSOR_PLUGIN_ROOT:-}" ]; then
    printf '{\n  "additional_context": "%s"\n}\n' "$escaped"
  elif [ -n "${CLAUDE_PLUGIN_ROOT:-}" ]; then
    printf '{\n  "hookSpecificOutput": {\n    "hookEventName": "SessionStart",\n    "additionalContext": "%s"\n  }\n}\n' "$escaped"
  else
    printf '{\n  "additional_context": "%s"\n}\n' "$escaped"
  fi
}
