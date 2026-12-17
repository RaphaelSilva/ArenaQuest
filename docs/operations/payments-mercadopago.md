# Mercado Pago — integration runbook

Everything that is specific to **Mercado Pago** as a payment provider: which account and
application to use, where each value is found in their panel, what goes on the Worker, how to
test, and what their answers mean. The provider-neutral rules — the configuration variables,
enabling and retiring a provider, the exceptions tab, refunds, the hourly reconcile — are in
[`payments.md`](./payments.md); this page does not repeat them.

A future provider gets its own page beside this one (`payments-<provider>.md`).

**Audience:** the operator of a label, with access to the Cloudflare account and to the Mercado
Pago account that will receive the money.

**Never write a credential in a file, a command line, a chat or a ticket.** Every secret on
this page is pasted at an interactive prompt.

---

## What the integration uses

| Mercado Pago product | Used for |
|---|---|
| **Checkout Pro** (hosted page, `POST /checkout/preferences`) | The student pays on Mercado Pago's page; the app never sees a card |
| **Payments API** (`GET /v1/payments/{id}`, `GET /v1/payments/search`) | Confirming a payment before anything is written to the ledger |
| **Refunds** (`POST /v1/payments/{id}/refunds`) | *Reembolsar* in the admin ledger |
| **Webhooks** (topic *Payments*) | The trigger that makes the API go and read the payment |

One Mercado Pago **application** per environment. The integration sends a single credential,
the application's **access token**, as `Authorization: Bearer …`; the public key is not used.

---

## The two values you need, and where they are

Both come from the **same application**. Mixing two applications is the most common mistake:
the checkout works and every notification is refused, or the reverse.

| Worker secret | What it is | Where in the panel |
|---|---|---|
| `PAYMENTS_MERCADOPAGO_SECRET_KEY` | the application's **Access Token** | *Suas integrações* → the application → **Credenciais** (*de produção* or *de teste*) → *Access Token* |
| `PAYMENTS_MERCADOPAGO_WEBHOOK_SECRET` | the application's webhook **signing secret** (*assinatura secreta*) | *Suas integrações* → the application → **Webhooks** → *Configurar notificações* → the secret shown under the URL |

The panel is at <https://www.mercadopago.com.br/developers/panel/app>.

Set them (each command prompts for the value; `<wEnv>` is `<label>-staging` or `<label>`):

```bash
bash scripts/create-secrets.sh PAYMENTS_MERCADOPAGO_SECRET_KEY     --env <wEnv>
bash scripts/create-secrets.sh PAYMENTS_MERCADOPAGO_WEBHOOK_SECRET --env <wEnv>
```

A secret takes effect at once; no deploy is needed.

### The webhook configuration

In the application's **Webhooks** screen:

- **URL:** `https://<apiHost>/v1/webhooks/payments/mercadopago` — the **API** host of that
  environment (`api-staging.taibudo.com`, `api.taibudo.com`), never the web origin. A URL on
  the web host answers `404` and nothing is delivered.
- **Events:** *Pagamentos* (Payments). Other topics may be ticked; the API ignores them.
- **Mode:** *teste* for a sandbox application, *produção* for the live one.

Every checkout also sends its own `notification_url` (the origin of the API that created it),
so a payment is notified even when the panel URL is wrong. The signing secret is still
required: a delivery whose signature does not verify with the Worker's secret is answered
`401` and nothing is written.

---

## Testing (sandbox)

Mercado Pago has no separate sandbox host. Testing is done with **test users**: accounts
created in the panel (*Suas integrações* → *Contas de teste*) that behave like real ones and
move no money.

You need two of them:

| Test user | Role |
|---|---|
| **Seller** (*vendedor*) | Owns the application whose credentials go on the staging Worker |
| **Buyer** (*comprador*) | Logs in on the hosted page and pays |

**The application must be created while logged in as the test seller.** This is the trap:

- An application on your **real** account, with production not activated, has "test"
  credentials that Mercado Pago refuses for Checkout Pro. Creating a preference answers
  `403 PA_UNAUTHORIZED_RESULT_FROM_POLICIES`, and the app shows *O provedor de pagamento está
  indisponível no momento*.
- The fix is to log in to the developer panel **as the test seller**, create the application
  there, configure its webhook, and copy *its* access token and *its* signing secret.

A test seller's token starts with `APP_USR-`, exactly like a production token. The prefix
proves nothing, which is why `PAYMENTS_KEY_MODE` is a declaration and not a check
([`payments.md`](./payments.md#key-mode-is-a-declaration--nothing-checks-it)).

### Paying as the test buyer

1. As a demo student, click *Pagar*. The hosted page opens in a new tab.
2. Choose **Saldo ou cartões salvos no Mercado Pago** and log in as the **test buyer**. The
   seller account cannot pay its own preference: the pay button is disabled.
3. Pay with the account balance or with one of the saved test cards.
4. Use the page's button to return to the app.

What the sandbox does and does not offer:

| Behaviour | In the sandbox |
|---|---|
| Account balance (`account_money`) | Works. Lands as *Online* with the label `account_money` |
| Saved test cards, logged in as the buyer | Works |
| Card typed as a guest (*Cartão — crédito ou pré-pago*) | The *Continuar* button stays disabled; use a saved card |
| **Pix** | **Never offered** in test mode. It can only be checked in production |
| Refund of a balance payment | Works |
| Refund of a **card** payment | **Refused** with test credentials. Only checkable in production |
| The seller panel's *Detalhes do pagamento* | Shows *Meio de pagamento: Não identificado* for a balance payment; the API reports `account_money` and that is what the ledger stores |

Test card numbers are in Mercado Pago's documentation, *Cartões de teste*; the cardholder name
`APRO` makes a payment approved.

---

## Going live

Production uses the application of the **real** account that receives the money.

1. In the panel, **activate production credentials** for the application (Mercado Pago asks
   for the business details).
2. If Pix is to be offered, the receiving account needs a **Pix key** registered in Mercado
   Pago. Without one the hosted page offers card and balance only, whatever the label lists.
3. Configure **Webhooks** in *produção* mode with the production API host.
4. Follow *Enable a provider on a label* in [`payments.md`](./payments.md#enable-a-provider-on-a-label):
   secrets first, then `PAYMENTS_PROVIDERS` and `PAYMENTS_KEY_MODE = live`, then deploy.
5. Run the go-live checklist in [`payments.md`](./payments.md#production-go-live-checklist):
   one real payment of R$ 1,00 and its refund. This is where **Pix** and a **card refund**
   are seen for the first time.

---

## Reading Mercado Pago's answers

A checkout the provider refused is closed `failed` and keeps the provider's status and code:

```bash
pnpm --filter api exec wrangler d1 execute <label>-db-staging --env <label>-staging --remote \
  --command "SELECT failure_detail, created_at FROM gateway_checkouts WHERE status = 'failed' ORDER BY created_at DESC LIMIT 3"
```

| What you see | Meaning | What to do |
|---|---|---|
| `HTTP 401`, `unauthorized` / *invalid access token* | The token is wrong, revoked or mistyped | Store the application's access token again |
| `HTTP 403`, `PA_UNAUTHORIZED_RESULT_FROM_POLICIES` | The token is valid but its account may not create a preference — typically an application on a real account without production activated | Use the **test seller's** application (staging) or activate production credentials (production) |
| `HTTP 400`, `invalid_items` or another body code | Mercado Pago refused the request body | A code defect, not a configuration one: report it with the code |
| `HTTP 429` or `5xx` | Mercado Pago is busy | Retry; the app answers `503 PAYMENTS_PROVIDER_BUSY` |
| Webhook answers `401`, log line `payments.webhook_rejected` | The Worker's signing secret is not the application's | Store the signing secret of the **same** application as the token |
| Webhook answers `404` | The URL is on the wrong host, or the provider is not bound on that label | Fix the URL; check `PAYMENTS_PROVIDERS` |
| Refund: *O Mercado Pago recusou o reembolso* (`409 PAYMENTS_REFUND_REFUSED`) | The provider refused. In the sandbox this is every card refund | In production, read the payment in the Mercado Pago panel |

A payment whose notification never arrived is still recorded: the hourly reconcile asks
Mercado Pago about every open checkout older than 30 minutes.

To check a token before storing it — the value never reaches a command line or a file. Paste
the token at the silent prompt and press Enter; `200` means the token is valid (not that it
may create a preference — only *Pagar* proves that):

```bash
read -rs MP_TOKEN && printf 'header = "Authorization: Bearer %s"\n' "$MP_TOKEN" \
  | curl -s -K - -o /dev/null -w '%{http_code}\n' https://api.mercadopago.com/users/me; unset MP_TOKEN
```

---

## What Mercado Pago sends, and what the API does with it

- A notification of topic **`payment`** carries a payment id. The API verifies the signature
  (`x-signature` over `data.id`, `x-request-id` and `ts`), **fetches the payment** from Mercado
  Pago and only then writes the ledger row. The notification's own body is never trusted.
- Notifications of topic **`merchant_order`** arrive around every payment. They are recorded
  as `ignored`.
- After a refund made in the app, Mercado Pago notifies the same payment again; those
  deliveries settle as `duplicate` and write nothing.
- The ledger reference is `mercadopago:<payment id>`. The *ID do pedido* (`ORD…`) shown in the
  seller panel is the order, a different number for the same purchase.

---

## Environments today

| Label · environment | Provider list | Mercado Pago application |
|---|---|---|
| budo · staging | `mercadopago:pix+card`, key mode `test` | the test seller's application; webhook on `api-staging.taibudo.com` |
| every other label and environment, budo production included | `none` | — |
