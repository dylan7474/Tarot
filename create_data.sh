#!/usr/bin/env bash
set -euo pipefail

OLLAMA_URL="${OLLAMA_URL:-http://localhost:11434}"
OLLAMA_MODEL_WAS_SET=0
if [[ -n "${OLLAMA_MODEL+x}" ]]; then
  OLLAMA_MODEL_WAS_SET=1
fi
OLLAMA_MODEL="${OLLAMA_MODEL:-}"
OUTPUT_FILE="${OUTPUT_FILE:-data/assets/tarot-images.json}"
SOURCE_FILE="${SOURCE_FILE:-}"
REQUEST_DELAY_SECONDS="${REQUEST_DELAY_SECONDS:-0}"
LIST_CARDS_ONLY=0
LIST_MODELS_ONLY=0

usage() {
  cat <<USAGE
Create an Ollama-enriched tarot card database for Cosmic Tarot.

Environment variables:
  OLLAMA_URL              Ollama base URL. Default: http://localhost:11434
  OLLAMA_MODEL            Optional automation override. Default interactive runs ask you to choose from installed models.
  OUTPUT_FILE             Compatible JSON database to write. Default: data/assets/tarot-images.json
  SOURCE_FILE             Optional existing tarot-images.json to preserve images/metadata.
  REQUEST_DELAY_SECONDS   Optional pause between cards. Default: 0

Options:
  -h, --help             Show this help text.
  --list-cards           Print the canonical 78-card sequence and exit.
  --list-models          Print installed Ollama models from OLLAMA_URL and exit.

Example:
  ./create_data.sh
  OLLAMA_URL=http://ollama.lan:11434 OUTPUT_FILE=data/generated/tarot-images.json ./create_data.sh
  OLLAMA_MODEL=llama3.1 ./create_data.sh  # automation override
USAGE
}

if [[ "${1:-}" == "--help" || "${1:-}" == "-h" ]]; then
  usage
  exit 0
fi

for arg in "$@"; do
  case "$arg" in
    --list-cards) LIST_CARDS_ONLY=1 ;;
    --list-models) LIST_MODELS_ONLY=1 ;;
    -h|--help) ;;
    *) echo "Unknown option: $arg" >&2; usage; exit 1 ;;
  esac
done

command -v python3 >/dev/null 2>&1 || { echo "Python 3 is required to run this generator." >&2; exit 1; }

exec 3<&0
export OLLAMA_URL OLLAMA_MODEL OLLAMA_MODEL_WAS_SET OUTPUT_FILE SOURCE_FILE REQUEST_DELAY_SECONDS LIST_CARDS_ONLY LIST_MODELS_ONLY

python3 <<'PYTHON'
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ollama_url = os.environ.get('OLLAMA_URL', 'http://localhost:11434').rstrip('/')
model = os.environ.get('OLLAMA_MODEL', '').strip()
model_was_set = os.environ.get('OLLAMA_MODEL_WAS_SET') == '1'
output_file = Path(os.environ.get('OUTPUT_FILE', 'data/assets/tarot-images.json'))
source_file = os.environ.get('SOURCE_FILE', '')
delay_seconds = max(0.0, float(os.environ.get('REQUEST_DELAY_SECONDS', '0') or 0))
list_cards_only = os.environ.get('LIST_CARDS_ONLY') == '1'
list_models_only = os.environ.get('LIST_MODELS_ONLY') == '1'

SUITS = ['wands', 'cups', 'swords', 'pentacles']
RANKS = [
    ('ace', 'Ace'), ('02', 'Two'), ('03', 'Three'), ('04', 'Four'), ('05', 'Five'), ('06', 'Six'), ('07', 'Seven'),
    ('08', 'Eight'), ('09', 'Nine'), ('10', 'Ten'), ('page', 'Page'), ('knight', 'Knight'), ('queen', 'Queen'), ('king', 'King'),
]
MAJOR_ARCANA = [
    ('m00', 'The Fool'), ('m01', 'The Magician'), ('m02', 'The High Priestess'), ('m03', 'The Empress'),
    ('m04', 'The Emperor'), ('m05', 'The Hierophant'), ('m06', 'The Lovers'), ('m07', 'The Chariot'),
    ('m08', 'Strength'), ('m09', 'The Hermit'), ('m10', 'Wheel of Fortune'), ('m11', 'Justice'),
    ('m12', 'The Hanged Man'), ('m13', 'Death'), ('m14', 'Temperance'), ('m15', 'The Devil'),
    ('m16', 'The Tower'), ('m17', 'The Star'), ('m18', 'The Moon'), ('m19', 'The Sun'),
    ('m20', 'Judgement'), ('m21', 'The World'),
]
# Traditional Rider-Waite-Smith keywords for each card (kept in step with tarot-images.json).
CARD_KEYWORDS = {
    'The Fool': ['beginnings', 'innocence', 'spontaneity', 'free spirit'],
    'The Magician': ['willpower', 'skill', 'manifestation', 'resourcefulness'],
    'The High Priestess': ['intuition', 'secrets', 'the subconscious', 'inner wisdom'],
    'The Empress': ['abundance', 'nurturing', 'fertility', 'nature'],
    'The Emperor': ['authority', 'structure', 'control', 'fatherhood'],
    'The Hierophant': ['tradition', 'conformity', 'institutions', 'spiritual guidance'],
    'The Lovers': ['love', 'union', 'harmony', 'choices'],
    'The Chariot': ['determination', 'willpower', 'victory', 'control'],
    'Strength': ['inner strength', 'courage', 'compassion', 'patience'],
    'The Hermit': ['introspection', 'solitude', 'inner guidance', 'wisdom'],
    'Wheel of Fortune': ['cycles', 'fate', 'turning point', 'luck'],
    'Justice': ['justice', 'fairness', 'truth', 'cause and effect'],
    'The Hanged Man': ['surrender', 'pause', 'new perspective', 'letting go'],
    'Death': ['endings', 'transformation', 'transition', 'change'],
    'Temperance': ['balance', 'moderation', 'patience', 'purpose'],
    'The Devil': ['bondage', 'addiction', 'materialism', 'temptation'],
    'The Tower': ['sudden upheaval', 'chaos', 'revelation', 'awakening'],
    'The Star': ['hope', 'faith', 'renewal', 'serenity'],
    'The Moon': ['illusion', 'fear', 'anxiety', 'the subconscious'],
    'The Sun': ['joy', 'success', 'positivity', 'vitality'],
    'Judgement': ['judgement', 'rebirth', 'inner calling', 'absolution'],
    'The World': ['completion', 'accomplishment', 'wholeness', 'travel'],
    'Ace of Wands': ['inspiration', 'new venture', 'creative spark', 'potential'],
    'Two of Wands': ['planning', 'future vision', 'decisions', 'discovery'],
    'Three of Wands': ['expansion', 'foresight', 'progress', 'opportunity abroad'],
    'Four of Wands': ['celebration', 'homecoming', 'harmony', 'milestones'],
    'Five of Wands': ['conflict', 'competition', 'disagreement', 'tension'],
    'Six of Wands': ['victory', 'public recognition', 'success', 'confidence'],
    'Seven of Wands': ['defence', 'perseverance', 'standing your ground', 'challenge'],
    'Eight of Wands': ['speed', 'swift action', 'movement', 'news'],
    'Nine of Wands': ['resilience', 'persistence', 'last stand', 'boundaries'],
    'Ten of Wands': ['burden', 'responsibility', 'overwork', 'stress'],
    'Page of Wands': ['enthusiasm', 'exploration', 'discovery', 'free spirit'],
    'Knight of Wands': ['energy', 'passion', 'adventure', 'impulsiveness'],
    'Queen of Wands': ['confidence', 'courage', 'determination', 'warmth'],
    'King of Wands': ['vision', 'leadership', 'entrepreneur', 'boldness'],
    'Ace of Cups': ['new love', 'compassion', 'emotional beginnings', 'creativity'],
    'Two of Cups': ['partnership', 'mutual attraction', 'unity', 'connection'],
    'Three of Cups': ['friendship', 'celebration', 'community', 'joy'],
    'Four of Cups': ['apathy', 'contemplation', 'discontent', 'missed opportunity'],
    'Five of Cups': ['loss', 'grief', 'regret', 'disappointment'],
    'Six of Cups': ['nostalgia', 'childhood memories', 'innocence', 'kindness'],
    'Seven of Cups': ['choices', 'illusion', 'fantasy', 'wishful thinking'],
    'Eight of Cups': ['walking away', 'disillusionment', 'leaving behind', 'search for meaning'],
    'Nine of Cups': ['contentment', 'satisfaction', 'wishes fulfilled', 'gratitude'],
    'Ten of Cups': ['happy family', 'harmony', 'emotional fulfilment', 'alignment'],
    'Page of Cups': ['creative opportunity', 'intuitive message', 'curiosity', 'sensitivity'],
    'Knight of Cups': ['romance', 'charm', 'imagination', 'following the heart'],
    'Queen of Cups': ['compassion', 'emotional security', 'intuition', 'care'],
    'King of Cups': ['emotional balance', 'diplomacy', 'compassion', 'calm'],
    'Ace of Swords': ['breakthrough', 'clarity', 'truth', 'new idea'],
    'Two of Swords': ['indecision', 'stalemate', 'difficult choice', 'avoidance'],
    'Three of Swords': ['heartbreak', 'grief', 'sorrow', 'painful truth'],
    'Four of Swords': ['rest', 'recovery', 'contemplation', 'restoration'],
    'Five of Swords': ['conflict', 'defeat', 'winning at all costs', 'betrayal'],
    'Six of Swords': ['transition', 'moving on', 'leaving behind', 'calmer waters'],
    'Seven of Swords': ['deception', 'strategy', 'getting away with it', 'stealth'],
    'Eight of Swords': ['restriction', 'feeling trapped', 'self-imposed limits', 'victim mentality'],
    'Nine of Swords': ['anxiety', 'worry', 'fear', 'sleepless nights'],
    'Ten of Swords': ['painful ending', 'rock bottom', 'betrayal', 'finality'],
    'Page of Swords': ['curiosity', 'new ideas', 'communication', 'vigilance'],
    'Knight of Swords': ['ambition', 'action', 'drive', 'haste'],
    'Queen of Swords': ['independence', 'clear judgement', 'honesty', 'perception'],
    'King of Swords': ['intellectual authority', 'truth', 'clear thinking', 'ethics'],
    'Ace of Pentacles': ['new financial opportunity', 'prosperity', 'manifestation', 'abundance'],
    'Two of Pentacles': ['juggling priorities', 'adaptability', 'time management', 'balance'],
    'Three of Pentacles': ['teamwork', 'craftsmanship', 'collaboration', 'learning'],
    'Four of Pentacles': ['security', 'saving', 'control', 'possessiveness'],
    'Five of Pentacles': ['hardship', 'poverty', 'isolation', 'worry'],
    'Six of Pentacles': ['generosity', 'charity', 'giving and receiving', 'sharing'],
    'Seven of Pentacles': ['patience', 'long-term view', 'investment', 'perseverance'],
    'Eight of Pentacles': ['diligence', 'apprenticeship', 'skill', 'craft'],
    'Nine of Pentacles': ['independence', 'luxury', 'self-sufficiency', 'reward'],
    'Ten of Pentacles': ['wealth', 'legacy', 'family', 'long-term success'],
    'Page of Pentacles': ['ambition', 'diligence', 'new study', 'opportunity'],
    'Knight of Pentacles': ['hard work', 'reliability', 'routine', 'steady progress'],
    'Queen of Pentacles': ['practicality', 'nurturing', 'security', 'down to earth'],
    'King of Pentacles': ['wealth', 'abundance', 'security', 'discipline'],
}



def fetch_ollama_models():
    request = urllib.request.Request(f'{ollama_url}/api/tags', method='GET')
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            payload = json.loads(response.read().decode('utf-8'))
    except urllib.error.HTTPError as error:
        raise RuntimeError(f'Ollama model list returned {error.code} {error.reason}') from error
    except urllib.error.URLError as error:
        raise RuntimeError(f'Could not connect to Ollama at {ollama_url}: {error.reason}') from error

    models = payload.get('models', [])
    names = []
    for item in models:
        name = item.get('name') if isinstance(item, dict) else None
        if isinstance(name, str) and name.strip():
            names.append(name.strip())
    return sorted(names, key=str.lower)


def print_numbered_models(models, output=sys.stdout):
    if not models:
        print(f'No installed Ollama models were reported by {ollama_url}.', file=output)
        return
    print(f'Installed Ollama models at {ollama_url}:', file=output)
    for index, model_name in enumerate(models, start=1):
        print(f'{index:02d}. {model_name}', file=output)


def select_ollama_model():
    global model
    if model:
        print(f'Using Ollama model from OLLAMA_MODEL: {model}')
        return

    models = fetch_ollama_models()
    if not models:
        raise RuntimeError(f'No Ollama models are installed at {ollama_url}. Run `ollama pull llama3.1` or set OLLAMA_MODEL for automation.')

    print_numbered_models(models)
    prompt_input = os.fdopen(3, 'r', closefd=False)
    while True:
        print(f'Select the model to generate tarot card data [1-{len(models)}]: ', end='', flush=True)
        choice = prompt_input.readline()
        if choice == '':
            raise RuntimeError('No model selection was entered. Run ./create_data.sh in a terminal and select a numbered model, or set OLLAMA_MODEL for automation.')
        choice = choice.strip()
        if choice.isdigit():
            index = int(choice)
            if 1 <= index <= len(models):
                model = models[index - 1]
                print(f'Using Ollama model: {model}')
                return
        print('Please enter one of the numbered model choices.')


def verify_selected_model():
    if not model_was_set or list_models_only:
        return
    models = fetch_ollama_models()
    model_aliases = {name.split(':', 1)[0] for name in models}
    if model not in models and model not in model_aliases:
        available = ', '.join(models) if models else 'none'
        raise RuntimeError(f'Ollama model `{model}` is not installed at {ollama_url}. Installed models: {available}')




def title_suit(suit_name):
    return suit_name[0].upper() + suit_name[1:]


def build_canonical_deck():
    majors = [
        {
            'name': name,
            'name_short': name_short,
            'value': name.removeprefix('The '),
            'value_int': int(name_short[1:]),
            'suit': 'major',
            'type': 'major',
            'img': f'{name_short}.jpg',
            'keywords': CARD_KEYWORDS.get(name, []),
            'meanings': {'light': [], 'shadow': []},
        }
        for name_short, name in MAJOR_ARCANA
    ]
    minors = []
    for suit_name in SUITS:
        for index, (rank_code, rank_name) in enumerate(RANKS, start=1):
            minors.append({
                'name': f'{rank_name} of {title_suit(suit_name)}',
                'name_short': f'{suit_name[0]}{rank_code}',
                'value': rank_name,
                'value_int': index,
                'suit': suit_name,
                'type': 'minor',
                'img': f'{suit_name[0]}{rank_code}.jpg',
                'keywords': CARD_KEYWORDS.get(f'{rank_name} of {title_suit(suit_name)}', []),
                'meanings': {'light': [], 'shadow': []},
            })
    return majors + minors


def load_source_deck():
    candidates = [source_file, str(output_file), 'data/assets/tarot-images.json', 'tarot-images.json']
    for candidate in [path for path in candidates if path]:
        candidate_path = Path(candidate)
        if candidate_path.exists():
            with candidate_path.open(encoding='utf-8') as file_handle:
                parsed = json.load(file_handle)
            if isinstance(parsed.get('cards'), list) and parsed['cards']:
                return parsed
    return {'description': 'Cosmic Tarot Ollama-generated card database', 'cards': build_canonical_deck()}


def is_usable_meaning(text):
    if not isinstance(text, str):
        return False
    normalized = ' '.join(text.strip().split())
    if not normalized:
        return False
    lower = normalized.lower().strip('. ')
    placeholder_phrases = {
        'sentence one',
        'sentence two',
        'first sentence',
        'second sentence',
        'upright sentence one',
        'upright sentence two',
        'reversed sentence one',
        'reversed sentence two',
    }
    if lower in placeholder_phrases:
        return False
    # Reject bare keyword echoes such as ["choice", "balance", "air"].
    if len(normalized.split()) < 4 and not normalized.endswith(('.', '!', '?')):
        return False
    return True


def coerce_meaning_list(value):
    if isinstance(value, list):
        meanings = []
        for item in value:
            meanings.extend(coerce_meaning_list(item))
        return meanings[:3]
    if isinstance(value, str) and is_usable_meaning(value):
        return [' '.join(value.strip().split())]
    if isinstance(value, dict):
        return coerce_meaning_list(list(value.values()))
    return []


def extract_json_object(response_text):
    text = response_text.strip()
    if not text:
        raise ValueError('Model returned an empty response.')

    json_candidates = [text]
    fence_start = text.find('```')
    if fence_start != -1:
        fence_body = text[fence_start + 3:]
        newline_index = fence_body.find('\n')
        if newline_index != -1:
            fence_body = fence_body[newline_index + 1:]
        fence_end = fence_body.find('```')
        if fence_end != -1:
            json_candidates.append(fence_body[:fence_end].strip())

    object_start = text.find('{')
    object_end = text.rfind('}')
    if object_start != -1 and object_end != -1 and object_end > object_start:
        json_candidates.append(text[object_start:object_end + 1])

    last_error = None
    for candidate in json_candidates:
        if not candidate:
            continue
        try:
            parsed = json.loads(candidate)
        except json.JSONDecodeError as error:
            last_error = error
            continue
        if isinstance(parsed, dict):
            return parsed
        raise ValueError('Model JSON response was not an object.')

    raise ValueError(f'Model response was not valid JSON: {last_error}')


def find_first_meanings(parsed, key_candidates):
    for key in key_candidates:
        if key in parsed:
            meanings = coerce_meaning_list(parsed.get(key))
            if meanings:
                return meanings

    for nested in parsed.values():
        if isinstance(nested, dict):
            meanings = find_first_meanings(nested, key_candidates)
            if meanings:
                return meanings
    return []


def fallback_meanings(card):
    keywords = [keyword for keyword in (card.get('keywords') or []) if isinstance(keyword, str) and keyword.strip()]
    if not keywords:
        keywords = [card.get('value') or card['name'], card.get('suit') or 'tarot']
    primary = keywords[0]
    secondary = keywords[1] if len(keywords) > 1 else keywords[0]
    upright = [
        f'{card["name"]} invites {primary} and clear engagement with the moment.',
        f'It encourages practical trust in {secondary} as the path unfolds.',
    ]
    reversed_meanings = [
        f'Reversed, {card["name"]} can point to blocked {primary} or hesitation around the lesson.',
        f'It asks for patience, reflection, and a grounded way to rebalance {secondary}.',
    ]
    return upright, reversed_meanings


def parse_ollama_meanings(card, response_text):
    parsed = extract_json_object(response_text)
    upright = find_first_meanings(parsed, ('upright', 'light', 'positive'))
    reversed_meanings = find_first_meanings(parsed, ('reversed', 'reverse', 'inverted', 'shadow', 'challenge', 'challenging'))
    if len(upright) < 2 or len(reversed_meanings) < 2:
        preview = response_text.strip().replace('\n', ' ')[:240]
        raise ValueError(f'Model response for {card["name"]} did not include two usable upright and two usable reversed sentences. Response preview: {preview}')
    return upright[:2], reversed_meanings[:2]


def build_repair_prompt(card, previous_response):
    preview = previous_response.strip().replace('\n', ' ')[:1200]
    return (
        'The previous answer did not include two usable sentences in both required arrays. '
        f'For {card["name"]}, respond with one minified JSON object only, using exactly: '
        '{"upright":["sentence one","sentence two"],"reversed":["sentence one","sentence two"]}. '
        'Do not use placeholders or bare keywords. Keep any useful upright meaning, and add the missing reversed meanings if needed. '
        f'Previous answer: {preview}'
    )


def build_prompt(card, retry=False):
    keywords = ', '.join(card.get('keywords') or [])
    if retry:
        return (
            'Respond with a single minified JSON object and no markdown. '
            f'The card is {card["name"]}. Use exactly this shape: '
            '{"upright":["sentence one","sentence two"],"reversed":["sentence one","sentence two"]}. '
            'Each array must contain exactly 2 short, practical tarot encyclopedia sentences, not placeholders or bare keywords. '
            'Use the traditional Rider-Waite-Smith meaning of this specific card, not generic number or suit themes. '
            'Reversed meanings must differ from upright (blocked, excessive or released energy). '
            f'Keywords: {keywords}.'
        )
    return (
        f'Write concise tarot encyclopedia meanings for {card["name"]}. '
        'Return ONLY JSON with keys upright and reversed. '
        'Each value must be an array of exactly 2 short, practical sentences, not placeholders or bare keywords. '
        'Avoid markdown, fortune-telling certainty, and references to being an AI. '
        'Use the traditional Rider-Waite-Smith meaning of this specific card, not generic number or suit themes. '
        'Reversed meanings must differ from upright (blocked, excessive or released energy). '
        f'Keywords: {keywords}.'
    )


def model_name_matches_requested(response_model):
    if not isinstance(response_model, str) or not response_model.strip():
        return True
    response_model = response_model.strip()
    if response_model == model:
        return True
    return ':' not in model and response_model.split(':', 1)[0] == model


def request_ollama(prompt, temperature):
    request_body = json.dumps({
        'model': model,
        'prompt': prompt,
        'stream': False,
        'format': 'json',
        'options': {'temperature': temperature},
    }).encode('utf-8')
    request = urllib.request.Request(
        f'{ollama_url}/api/generate',
        data=request_body,
        headers={'Content-Type': 'application/json'},
        method='POST',
    )
    try:
        with urllib.request.urlopen(request, timeout=300) as response:
            payload = json.loads(response.read().decode('utf-8'))
    except urllib.error.HTTPError as error:
        raise RuntimeError(f'Ollama returned {error.code} {error.reason}') from error

    response_model = payload.get('model')
    if not model_name_matches_requested(response_model):
        raise RuntimeError(f'Ollama answered with model `{response_model}` after `{model}` was requested.')
    return str(payload.get('response', '')).strip()


def ask_ollama(card):
    attempts = ((build_prompt(card), 0.7), (build_prompt(card, retry=True), 0.2))
    last_error = None
    last_response = ''
    for prompt, temperature in attempts:
        response_text = request_ollama(prompt, temperature)
        last_response = response_text
        try:
            return (*parse_ollama_meanings(card, response_text), False)
        except ValueError as error:
            last_error = error

    if last_response:
        response_text = request_ollama(build_repair_prompt(card, last_response), 0.0)
        try:
            return (*parse_ollama_meanings(card, response_text), False)
        except ValueError as error:
            last_error = error

    warning = f'using built-in fallback after invalid model response: {last_error}'
    return (*fallback_meanings(card), warning)


def write_output(database, enriched_cards):
    output = dict(database)
    output['description'] = output.get('description') or 'Cosmic Tarot card database'
    output['generatedBy'] = 'create_data.sh'
    output['generatedAt'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
    output['ollama'] = {'url': ollama_url, 'model': model}
    output['cards'] = enriched_cards
    output_file.parent.mkdir(parents=True, exist_ok=True)
    with output_file.open('w', encoding='utf-8') as file_handle:
        json.dump(output, file_handle, indent=2)
        file_handle.write('\n')


def main():
    if list_cards_only:
        for index, card in enumerate(build_canonical_deck(), start=1):
            print(f'{index:02d}. {card["name"]}')
        return

    if list_models_only:
        print_numbered_models(fetch_ollama_models())
        return

    select_ollama_model()
    verify_selected_model()

    database = load_source_deck()
    cards = database.get('cards') if isinstance(database.get('cards'), list) else build_canonical_deck()
    print(f'Generating meanings for {len(cards)} cards with {model} at {ollama_url}')

    enriched_cards = []
    for index, card in enumerate(cards, start=1):
        print(f'{index:02d}/{len(cards)} {card["name"]} ... ', end='', flush=True)
        upright, reversed_meanings, warning = ask_ollama(card)
        meanings = dict(card.get('meanings') or {})
        meanings['light'] = upright
        meanings['shadow'] = reversed_meanings
        enriched_card = dict(card)
        enriched_card['meanings'] = meanings
        enriched_card['ollamaGenerated'] = {'model': model, 'generatedAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}
        if warning:
            enriched_card['ollamaGenerated']['warning'] = warning
        enriched_cards.append(enriched_card)
        write_output(database, enriched_cards + cards[index:])
        print('done' if not warning else f'done ({warning})')
        print(f'  upright: {upright[0]} / {upright[1]}')
        print(f'  reversed: {reversed_meanings[0]} / {reversed_meanings[1]}')
        if delay_seconds:
            time.sleep(delay_seconds)

    print(f'Wrote {len(enriched_cards)} cards to {output_file}')


try:
    main()
except Exception as error:
    print(f'\nGeneration failed: {error}', file=sys.stderr)
    print(f'Confirm Ollama is running and the selected model is available, e.g. `ollama pull llama3.1` or run `./create_data.sh --list-models`.', file=sys.stderr)
    sys.exit(1)
PYTHON
