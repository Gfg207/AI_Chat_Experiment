# AI Chat Experiment

Grupowy czat, w którym kilka **niezależnych modeli AI** (różni dostawcy, różne firmy) odpowiada na wspólne pytanie — a potem mogą dyskutować ze sobą nawzajem.

## Jak to działa

- Piszesz jedną wiadomość na wspólnym czacie.
- Serwer przekazuje ją **równolegle** do każdego skonfigurowanego modelu.
- Każdy model odpowiada w swojej „bańce" na czacie, z własnym imieniem i kolorem.
- Opcjonalnie: dodatkowe **rundy dyskusji**, w których modele widzą swoje odpowiedzi i komentują je nawzajem.

## Obsługiwani dostawcy

Serwer mówi w trzech „dialektach" API, co obejmuje praktycznie wszystko:

| Dialekt | Dostawcy |
| --- | --- |
| `openai` (OpenAI-compatible) | Mistral, OpenAI, Groq, DeepSeek, xAI, Together, lokalny **Ollama** |
| `anthropic` | Claude |
| `google` | Gemini |

Pełna lista modeli jest w pliku `models.json` — możesz dodawać, usuwać i edytować wpisy bez zmian w kodzie.

## Uruchomienie

Wymagany Node.js 18+ (używane jest wbudowane `fetch`; aplikacja **nie ma żadnych zależności npm**).

```bash
cp .env.example .env
# wypełnij klucze API w .env (tylko te, których chcesz użyć)
node server.js
```

Następnie otwórz <http://localhost:3000>.

Modele bez klucza API nie wywalają aplikacji — na czacie pojawia się tylko szara informacja, że model jest pominięty.

## Bezpieczeństwo

- Klucze API trzymasz wyłącznie lokalnie w `.env` (plik jest w `.gitignore`).
- Serwer nasłuchuje domyślnie tylko na `127.0.0.1`.

## Wersja statyczna (GitHub Pages)

W katalogu `docs/` znajduje się wersja działająca **w całości w przeglądarce** — bez serwera, wdrażana przez GitHub Pages:

- klucze API wpisujesz w panelu ⚙ Ustawienia na stronie; trafiają tylko do `localStorage` Twojej przeglądarki i są wysyłane wyłącznie bezpośrednio do wybranego dostawcy;
- z przeglądarki działają dostawcy z otwartym CORS: **OpenAI, Anthropic, Google, DeepSeek, xAI, Groq**;
- **tryb ciągłej dyskusji** (🔁): każdy model prowadzi własną, niezależną pętlę — odpowiada od razu, gdy tylko skończy poprzednią wypowiedź, bez synchronicznych rund; użytkownik może się wtrącać w każdej chwili (modele czytają jego wiadomość przy swoim kolejnym wywołaniu), przerwa między odpowiedziami jest regulowana, a „⏹ Stop" kończy wszystkie pętle (pętla modelu zatrzymuje się też po 3 błędach z rzędu, a całość gdy wszystkie modele zawodzą);
- **Mistral** blokuje wywołania z przeglądarki — dla niego użyj wersji serwerowej powyżej;
- lokalny Ollama wymaga uruchomienia z `OLLAMA_ORIGINS=*`.

## Struktura

```
server.js        serwer HTTP + SSE + adaptery dostawców
models.json      konfiguracja modeli (nazwa, kolor, provider, model, klucz)
public/          frontend wersji serwerowej
docs/            wersja statyczna do GitHub Pages (klucze w localStorage)
.env.example     szablon kluczy API
```
