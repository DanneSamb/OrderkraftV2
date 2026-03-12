# Orderkraft

Orderkraft är en ny intern fullstack-webbapp för serviceföretag med tydlig datamodell, serverstyrd auth/session, roll- och behörighetsstyrning och riktiga kärnflöden för kunder, bokningar, fakturor och administration.

## Stack

- Frontend: React 19 + React Router + Vite + TypeScript
- Backend: Express 5 + TypeScript
- Databas: SQLite via `better-sqlite3`
- Auth: hashade lösenord (`bcryptjs`) + server-side sessions i databasen
- Test: Vitest + Supertest

## Projektstruktur

- `web/` – React-frontend
- `server/` – Express-API, auth, routes, databas, migreringar och seed
- `shared/` – delade typer och behörighetskonstanter
- `tests/` – API-integrationstester
- `data/` – lokal SQLite-databas och uppladdade filer

## Funktioner som finns nu

- Inloggning, logout och session med skyddade API-endpoints
- Roller: `ADMIN`, `EMPLOYEE`
- Individuella behörigheter som styr både UI och backend
- Dashboard med dagens bokningar, fakturastatistik, aktivitet och uppföljning
- Kundregister med sök, filter, ansvarig användare, installationsdata och e-postinsamling
- Bokningskalender med månadsvy, användarväxling, kapacitetsfärgning, skapa/redigera/duplicera/delegera/radera och bilduppladdning
- Fakturamodul med utkast, line items, summeringar, historik och statusflöde
- Inställningar för företag, fakturamall, kalenderkapacitet, material, timtaxor, profil och anställda
- Seedad lokal demo-miljö
- Automatiska API-tester för kärnflöden

## Kom igång lokalt

1. Installera beroenden:

```bash
npm install
```

2. Skapa en ren lokal databas med demo-data:

```bash
npm run db:reset
```

3. Starta utvecklingsmiljön:

```bash
npm run dev
```

- Frontend: `http://localhost:5173`
- API: `http://localhost:4000`

## Kör som byggd lokal produkt

Bygg först frontend och backend:

```bash
npm run build
```

Starta sedan den byggda appen där backend serverar frontend från samma port:

```bash
npm start
```

Öppna:

- `http://localhost:4000`

## Testkonton

Skapas automatiskt om databasen är tom.

- Admin: `admin` / `admin1234`
- Employee: `emma` / `employee1234`

## Viktiga kommandon

```bash
npm run dev
npm run build
npm start
npm run db:migrate
npm run db:seed
npm run db:reset
npm test
```

## Hur databasen sätts upp

- SQL-migreringar finns i `server/migrations/`
- `npm run db:migrate` läser in och kör nya `.sql`-filer
- `npm run db:seed` säkerställer standardadmin och lägger in demo-data om kundregistret är tomt
- `npm run db:reset` tar bort lokal databas och uploads, kör migreringar och seed på nytt

## Lokala testflöden att prova

1. Logga in som `admin`
2. Gå till `Kunder` och skapa eller redigera en kund
3. Gå till `Bokningskalender` och skapa en bokning, gärna med ny kund direkt i bokningsflödet
4. Gå till `Fakturor` och skapa ett utkast, skicka det för godkännande och markera det som godkänt/skickat
5. Gå till `Inställningar` och ändra kalenderkapacitet eller fakturamall
6. Testa att logga in som `emma` och verifiera att personaladministration blockeras

## Kvalitetsstatus

Verifierat i detta arbete:

- `npm run build:server`
- `npm run build:web`
- `npm test`
- Lokal produktstart med svar från `/api/health` och byggd HTML från `/`

## Kvar att bygga vidare på

Grunden är fungerande och testbar, men några tydliga nästa steg finns fortfarande:

- bättre modal/dialog-UX för vissa formulär
- mer avancerad kalenderdrag/drop och veckovy
- PDF/export för fakturor
- mer finkornig auditlogg och fler frontendtester
- UI för logotypuppladdning i settings (backend finns redan)
