#!/usr/bin/env bash
# Moves the dashboard to another machine. Usage: sudo bash move.sh pack | restore FILE
exec bash "$(dirname "${BASH_SOURCE[0]}")/installer/move.sh" "$@"
