#!/usr/bin/env bash
# exit on error
set -o errexit

npm install

echo "Installing Puppeteer browsers..."
npx puppeteer browsers install chrome
