# Assistive (AI) features

Assistive features are **optional**. Drivers can turn them off in Settings, and no core workflow depends on them. Today everything runs **offline on the device** and no language model is used.

## Architecture

```
feature components ──► AiAssistantService (facade, on/off setting)
                           │
                           ├─► AiProvider (abstract)  ◄── MockAiProvider (deterministic, local)
                           │                          ◄── future RemoteAiProvider (backend endpoint)
                           └─► detectExpenseAnomalies (fixed rules)
```

- Components never import a provider. `AiProvider` is bound in `provideMockDataAccess()`.
- Generated content is returned as `AiInsight` sections made of **translation keys plus data parameters**. It is therefore localised, and it can only express predefined statements about real data.
- Every insight carries `provider` (`mock-local`, `rules` or `remote`) and a `disclaimerKey`. `AiInsightCard` always shows both.

## A. Trip briefing

`MockAiProvider.generateTripBriefing` summarises facts already in the app:

- **Route.** Origin, destination, intermediate stops, planned window, planned distance, border crossings.
- **Required documents.** Matched against the driver's, vehicle's, trailer's and trip's records: missing, expired, expiring soon or unknown.
- **Inspection.** Passed, outstanding, or a safety-critical failure.
- **Instructions.** Dispatch instructions, verbatim.
- **Recorded warnings.** Delays, open incidents, hazardous cargo, foreign-currency budget lines, a pending decline.
- **Missing information.** Stops with no planned time, no cargo quantities, containers without seals or trailer, no planned distance.

It does **not** produce live traffic, weather, road closures, legal requirements or vehicle condition. The disclaimer says so.

## B. Expense and fuel anomaly hints

[`expense-anomaly-rules.ts`](../src/app/core/ai/expense-anomaly-rules.ts) applies fixed rules with thresholds from `AppConfig.anomalies`:

| Rule | Flag when |
| --- | --- |
| `fuelOverTank` | Litres > tank capacity × `fuelTankShare` |
| `fuelPriceHigh` | Price per litre > median of ≥ 2 same-currency records × (1 + `fuelPriceDeviation`) |
| `missingOdometer` | Fuel record without an odometer reading |
| `possibleDuplicate` | Same category, amount and currency, same trip or supplier, within `duplicateWindowHours` |
| `missingReceipt` | No receipt above `receiptRequiredAboveMinor[currency]` |
| `budgetOverrun` | Same-currency spend > trip budget × (1 + `budgetOverrunShare`) |

The results are labelled *potential issues to review — not proof of an error or fraud*. Currencies are never mixed. No statistical or machine-learning accuracy is claimed.

## C. Incident report assistance

`draftIncidentReport` takes the driver's own words and returns:

- the same text with **only** whitespace, capitalisation and final punctuation tidied
- a suggested type and severity based on Portuguese and English keywords, showing the matched words for transparency. It returns no suggestion rather than guessing.
- questions the report doesn't yet answer (injuries, other parties, quantity, whether the vehicle can continue, location, immediate action, photos)

Nothing is applied automatically. The driver taps "Use this text" or "Apply" per field, and the saved incident records `assistantUsed: true`.

## Integrating a real model later

1. Create a server endpoint, for example a **Supabase Edge Function** `ai-assist`, that:
   - authenticates the caller with the user's Supabase JWT and checks tenant membership
   - validates and size-limits input, and strips or minimises personal data
   - applies per-user and per-organisation rate limits
   - holds the vendor API key in server-side secrets (`supabase secrets set …`)
   - returns the **same** `AiInsight` / `IncidentDraft` shapes, with `provider: 'remote'`
   - logs prompts and outputs for audit under a retention policy
2. Implement `RemoteAiProvider extends AiProvider` that calls the endpoint over HTTPS, with a timeout. Fall back to `MockAiProvider` when offline.
3. Keep the guardrails:
   - the model receives only the context assembled by `AiAssistantService`
   - the driver must review and confirm every output
   - disclaimers stay visible

**Never** put an OpenAI, Anthropic or other vendor key in Angular source, `environment*.ts`, Capacitor assets or device storage. Never call a vendor API directly from the app.
