# Proxy CORS (Cloudflare Worker)

Kilka API (NVIDIA, Mistral) nie pozwala wołać się bezpośrednio z przeglądarki — brak nagłówków CORS.
Ten malutki worker przekazuje zapytania w Twoim imieniu i dokłada nagłówki CORS, dzięki czemu
strona GitHub Pages może korzystać z tych dostawców. Klucze API nadal trafiają tylko do dostawcy —
przez **Twój własny** worker.

## Wdrożenie (5 minut, darmowy plan)

1. Załóż konto na https://workers.cloudflare.com → **Create Worker**.
2. Usuń przykładowy kod i wklej całą zawartość `worker.js` z tego katalogu.
3. W pierwszej linii ustaw własny token: `const TOKEN = 'jakiś-losowy-ciag';`
4. **Deploy** → skopiuj adres workera, np. `https://moj-proxy.twoja-nazwa.workers.dev`.
5. Na stronie czatu: ⚙ Ustawienia → pole **Proxy URL** → wklej:
   `https://moj-proxy.twoja-nazwa.workers.dev?token=jakiś-losowy-ciag`
   → **Zapisz** → **Testuj klucze** przy Nemotronie powinno być ✓.

## Jak to działa

- Strona woła: `POST https://twoj-worker.workers.dev?token=…&target=<zakodowany URL dostawcy>`,
- worker sprawdza token, sprawdza, czy `target` jest na białej liście dozwolonych hostów,
  przekazuje nagłówki (w tym `Authorization` / `x-api-key`) i treść żądania 1:1,
- dokłada nagłówki CORS i zwraca odpowiedź przeglądarce.

## Bezpieczeństwo

- Token chroni przed obcymi używającymi Twojego workera — ustaw go koniecznie.
- Biała lista `ALLOWED_ORIGINS` ogranicza worker do znanych API — nie dodawaj do niej hostów,
  których nie znasz.
- Worker nie loguje ani nie przechowuje treści zapytań (Cloudflare może logować metadane
  zgodnie ze swoją polityką).
