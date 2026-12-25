#!/usr/bin/env bash
# MinePanel installer entry point. Usage: sudo bash install.sh
exec bash "$(dirname "${BASH_SOURCE[0]}")/installer/install.sh" "$@"
