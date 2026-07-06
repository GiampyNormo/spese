# Spese ✦

PWA per tracciare le spese personali, con inserimento manuale e assistente AI (Claude) a cui basta dettare o scrivere per registrare le transazioni in automatico.

Grafica dark ispirata a Money Manager. Vanilla HTML/CSS/JS, nessun build. Tutti i dati restano **solo sul dispositivo** (localStorage): niente server, niente account.

## Funzioni

- Riepilogo mensile Entrate / Uscite / Saldo
- Transazioni raggruppate per giorno, con categorie a icone e conti
- Statistiche con grafico a ciambella per categoria
- Vista Conti con saldi (saldo iniziale + entrate − uscite)
- **Assistente AI**: scrivi o detta «12 euro di pizza con la carta e ieri 30 di benzina in contanti» → Claude estrae le transazioni e le propone da confermare
- **Blocco con PIN**: codice di 6 cifre all'apertura; i dati sul dispositivo sono cifrati (AES-GCM, chiave derivata dal PIN via PBKDF2). Il PIN non viene mai salvato.
- Backup/ripristino in JSON

## Uso

Apri il sito e — su iPhone da Safari — **Condividi → Aggiungi a Home** per installarla come app.

Per attivare l'assistente AI scegli un motore in **Altro → Assistente AI** e incolla la relativa chiave (resta solo sul tuo dispositivo):

- **Google Gemini** (predefinito, **gratis**, senza carta di credito): crea la chiave su [aistudio.google.com/apikey](https://aistudio.google.com/apikey). Piano gratuito ampiamente sufficiente per uso personale.
- **Claude / Anthropic** (a pagamento, frazioni di centesimo a spesa): chiave da [console.anthropic.com](https://console.anthropic.com).

## Privacy

Il codice di questo repository non contiene dati personali. Spese, conti e chiave API vivono esclusivamente nel `localStorage` del browser/telefono, **in forma cifrata** (sbloccabili solo col PIN), e non vengono mai caricati qui.

Se dimentichi il PIN i dati non sono recuperabili: conviene esportare ogni tanto un backup da *Altro → Dati → Esporta backup*.

## Sviluppo locale

```sh
python3 -m http.server 8090
```
Poi apri http://localhost:8090
