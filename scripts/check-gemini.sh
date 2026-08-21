#!/usr/bin/env bash
#
# Shows what Gemini actually does with our extraction request.
#
# Answers three things in one run:
#   1. which models this key can actually call
#   2. whether our exact request succeeds
#   3. what the reply literally looks like, before any parsing
#
# Usage, from the project root:
#   bash scripts/check-gemini.sh YOUR_GEMINI_KEY
# or, if the key is in .env:
#   bash scripts/check-gemini.sh

set -u

KEY="${1:-}"
if [ -z "$KEY" ] && [ -f .env ]; then
  KEY=$(grep -E '^GEMINI_API_KEY=' .env | cut -d= -f2- | tr -d '"' | tr -d "'" | tr -d '\r')
fi

if [ -z "$KEY" ]; then
  echo "No key. Pass it as an argument, or add GEMINI_API_KEY= to .env"
  exit 1
fi

API="https://generativelanguage.googleapis.com/v1beta"

echo "==================================================================="
echo "1. MODELS THIS KEY CAN CALL (that support generateContent)"
echo "==================================================================="
curl -s -m 40 "$API/models?key=$KEY&pageSize=200" > /tmp/gm.json 2>/dev/null \
  || curl -s -m 40 "$API/models?key=$KEY&pageSize=200" -o gm.json

FILE=/tmp/gm.json
[ -f "$FILE" ] || FILE=gm.json

python -c "
import json,io,sys
try:
    d=json.load(io.open('$FILE',encoding='utf-8'))
except Exception as e:
    print('  could not read model list:', e); sys.exit()
if 'error' in d:
    print('  API error:', json.dumps(d['error'])[:300]); sys.exit()
ms=[m for m in d.get('models',[]) if 'generateContent' in m.get('supportedGenerationMethods',[])]
flash=[m for m in ms if 'flash' in m['name']]
print('  total usable models:', len(ms))
print()
print('  FLASH models (what we want):')
for m in flash: print('   -', m['name'].replace('models/',''))
" 2>/dev/null || echo "  (python parse failed; raw head below)"

echo
echo "==================================================================="
echo "2. OUR EXACT REQUEST"
echo "==================================================================="

MODEL="${GEMINI_MODEL:-gemini-3.6-flash}"
echo "  model: $MODEL"
echo

cat > /tmp/greq.json <<'JSON'
{
  "systemInstruction": { "parts": [{ "text": "You turn a student's one-line marketplace description into a table. Extract ONLY details actually written. Never invent." }] },
  "contents": [{ "role": "user", "parts": [{ "text": "Netters Atlas Anatomy textbook, neatly used, front and back cover intact, 9th edition, 12k" }] }],
  "generationConfig": {
    "responseMimeType": "application/json",
    "temperature": 0.1,
    "maxOutputTokens": 500,
    "responseSchema": {
      "type": "object",
      "properties": {
        "title": { "type": "string" },
        "price": { "type": "integer" },
        "category": { "type": "string", "enum": ["electronics","appliances","furniture","books","fashion","housing","roommate","other"] },
        "condition": { "type": "string", "enum": ["new","fairly_used","used","not_applicable"] },
        "specs": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": { "label": { "type": "string" }, "value": { "type": "string" } },
            "required": ["label","value"]
          }
        }
      },
      "required": ["title","category","specs"]
    }
  }
}
JSON

echo "  --- HTTP status ---"
curl -s -o /tmp/gres.json -w "  %{http_code}\n" -m 60 \
  -X POST "$API/models/$MODEL:generateContent?key=$KEY" \
  -H "Content-Type: application/json" \
  --data-binary @/tmp/greq.json

echo
echo "  --- RAW RESPONSE (first 1500 chars) ---"
head -c 1500 /tmp/gres.json
echo
echo
echo "  --- THE TEXT PART, EXACTLY AS RETURNED ---"
python -c "
import json,io
try:
    d=json.load(io.open('/tmp/gres.json',encoding='utf-8'))
except Exception as e:
    print('  unparseable:', e); raise SystemExit
if 'error' in d:
    print('  ERROR:', json.dumps(d['error'], indent=2)[:600]); raise SystemExit
c=(d.get('candidates') or [{}])[0]
print('  finishReason:', c.get('finishReason'))
parts=(c.get('content') or {}).get('parts') or []
print('  parts:', len(parts))
for i,p in enumerate(parts):
    t=p.get('text')
    print('  part',i,'keys:',list(p.keys()))
    if t is not None:
        print('  ----- text begins -----')
        print(t[:800])
        print('  ----- text ends -----')
" 2>/dev/null

echo
echo "==================================================================="
echo "Paste everything above."
echo "==================================================================="
