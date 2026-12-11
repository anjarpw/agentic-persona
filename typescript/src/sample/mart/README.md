# Mart sample

Three personas serve one customer order, backed by a model running locally in [Ollama](https://ollama.com):

- `cashier` scans the items into the basket and takes the payment.
- `barista` prepares the coffees: ice, syrup, milk and sugar.
- `kitchen` prepares the food: cutlery and reheating.

The items for sale and their stock are defined in `mart.ts`. The tools change only that data in memory, so no other service or API key is needed.

## Prerequisites

- Node.js 22 or newer
- Ollama, running on `http://localhost:11434`
- A model that supports tool calling (default: `qwen3.5:2b`)

## Setup

Run these from the `typescript` folder:

```sh
npm install
ollama pull qwen3.5:2b
```

If Ollama is not already running, start it with `ollama serve` in another terminal.

## Run

```sh
npx tsx src/sample/mart/index.ts
```

Without an argument, the order is one iced latte with oat milk and vanilla syrup, one beef curry rice with a spoon, and two mineral waters. To order something else:

```sh
npx tsx src/sample/mart/index.ts "One hot americano with less sugar and one chicken bento with chopsticks."
```

## Settings

To change the settings, copy `.env.sample` to `.env` in the `typescript` folder and edit it. Git ignores `.env`.

| Variable | Default | Meaning |
|---|---|---|
| `OLLAMA_MODEL` | `qwen3.5:2b` | Model to run; it must support tool calling |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Where Ollama is listening |

A variable set in your shell takes priority over `.env`.

PowerShell (the variable stays set for the rest of the terminal session):

```powershell
$env:OLLAMA_MODEL = "granite4.1:3b"
npx tsx src/sample/mart/index.ts
```

Bash:

```sh
OLLAMA_MODEL=granite4.1:3b npx tsx src/sample/mart/index.ts
```

Note that `npm run dev` does not run this sample: it still points at `src/index.ts`.

## Output

Each loop starts with its number and the active persona:

| Line | Meaning |
|---|---|
| `sent:` | The size of the call to the model: messages, tool definitions, words and estimated tokens |
| `says:` | A reply in words from the model |
| `->` | A tool call made by the model |
| `<-` | The result of a tool call |
| `log:` | A new entry in the cashier activity log |

The sizes count the messages and the tool definitions together; `(tools ~N)` is the share of the tool definitions. They are estimates: a token is taken as 4 characters, and the tokens added by the model's chat template are not counted. `ollama.ts` gives the model a context of 8192 tokens, which the reply shares.

After the run, the program prints the number of calls to the model with their estimated input tokens, the basket with the steps of each item, whether all items were scanned and paid for, and the whole cashier activity log. The activity log is also printed if the run fails.

The log holds only what was done: a call that failed appears as a failed result, not as a log entry.

## Known limitation

Small models tend to answer before all the work is done, and a reply without a tool call ends the run. The program then reminds the model up to three times. This sample has not been tested with a real model.

## Sample Log
```
Model: qwen3.5:2b
Order: I would like one iced latte with oat milk and vanilla syrup, one beef curry rice with a spoon, and two mineral waters.
You are the cashier of a mart.
Scan every item the customer orders, once each, then confirm_all_scanned.
Please take note that coffee drinks or meal may have options to choose. Please ensure you have filled all the options.
Items for sale:
- CF-LATTE (Caffe latte), 20 left, options: temperature=hot|iced, syrup=none|vanilla|caramel|hazelnut, milk=whole|oat|soy|almond, sugar=none|less|normal|extra
- CF-AMERICANO (Americano), 20 left, options: temperature=hot|iced, syrup=none|vanilla|caramel|hazelnut, sugar=none|less|normal|extra
- CF-CAPPUCCINO (Cappuccino), 15 left, options: temperature=hot|iced, syrup=none|vanilla|caramel|hazelnut, milk=whole|oat|soy|almond, sugar=none|less|normal|extra
- FD-BENTO-CHICKEN (Chicken bento), 10 left, options: cutlery=none|spoon|fork|chopsticks
- FD-CURRY-BEEF (Beef curry rice), 8 left, options: cutlery=none|spoon|fork|chopsticks
- FD-ONIGIRI-TUNA (Onigiri tuna), 12 left, options: none
- OR-WATER (Mineral water), 40 left, options: none
- OR-CHIPS (Potato chips), 25 left, options: none
- OR-CHOCOLATE (Chocolate bar), 30 left, options: none
Basket:
empty
Do not answer in text while a tool call is still needed.
Next step: call scan_item for each item of the order not yet in the basket, then confirm_all_scanned

[loop 1] cashier
  sent: 2 messages + 4 tools, 254 words, ~716 tokens (tools ~372)
  -> scan_item {"sku":"CF-LATTE","quantity":1,"options":{"milk":"oat","syrup":"vanilla","temperature":"iced"}}
  -> scan_item {"sku":"FD-CURRY-BEEF","quantity":1,"options":{"cutlery":"spoon"}}
  -> scan_item {"sku":"OR-WATER","quantity":1}
  -> scan_item {"sku":"OR-WATER","quantity":1}
You are the cashier of a mart.
Scan every item the customer orders, once each, then confirm_all_scanned.
Please take note that coffee drinks or meal may have options to choose. Please ensure you have filled all the options.
Items for sale:
- CF-LATTE (Caffe latte), 19 left, options: temperature=hot|iced, syrup=none|vanilla|caramel|hazelnut, milk=whole|oat|soy|almond, sugar=none|less|normal|extra
- CF-AMERICANO (Americano), 20 left, options: temperature=hot|iced, syrup=none|vanilla|caramel|hazelnut, sugar=none|less|normal|extra
- CF-CAPPUCCINO (Cappuccino), 15 left, options: temperature=hot|iced, syrup=none|vanilla|caramel|hazelnut, milk=whole|oat|soy|almond, sugar=none|less|normal|extra
- FD-BENTO-CHICKEN (Chicken bento), 10 left, options: cutlery=none|spoon|fork|chopsticks
- FD-CURRY-BEEF (Beef curry rice), 7 left, options: cutlery=none|spoon|fork|chopsticks
- FD-ONIGIRI-TUNA (Onigiri tuna), 12 left, options: none
- OR-WATER (Mineral water), 38 left, options: none
- OR-CHIPS (Potato chips), 25 left, options: none
- OR-CHOCOLATE (Chocolate bar), 30 left, options: none
Basket:
- for item id: B1, (basket item CF-LATTE), you need to: adding ice, adding syrup with flavor, add milk or its substitution
- for item id: B2, (basket item FD-CURRY-BEEF), you need to: add utensil/cutlery of requested, reheat the food
- for item id: B3, (basket item OR-WATER)
- for item id: B4, (basket item OR-WATER)
Do not answer in text while a tool call is still needed.
Next step: call scan_item for each item of the order not yet in the basket, then confirm_all_scanned
  <- scan_item {"status":"success","output":{"basketItemId":"B1"}}
  <- scan_item {"status":"success","output":{"basketItemId":"B2"}}
  <- scan_item {"status":"success","output":{"basketItemId":"B3"}}
  <- scan_item {"status":"success","output":{"basketItemId":"B4"}}
  log: scan (basketItemId=B1, basketItemSku=CF-LATTE)
  log: scan (basketItemId=B2, basketItemSku=FD-CURRY-BEEF)
  log: scan (basketItemId=B3, basketItemSku=OR-WATER)
  log: scan (basketItemId=B4, basketItemSku=OR-WATER)

[loop 2] cashier
  sent: 7 messages + 4 tools, 321 words, ~913 tokens (tools ~372)
  -> confirm_all_scanned {}
You are the cashier of a mart.
All items are scanned. Number of items: 4
Proceed to payment when every item is ready, otherwise handed it over to barista or kitchen.
Paid: no
Do not answer in text while a tool call is still needed.
Next step: call switch_persona with barista if there is coffee in basket items that needs to prepared.
  <- confirm_all_scanned {"status":"success"}

[loop 3] cashier
  sent: 9 messages + 4 tools, 180 words, ~616 tokens (tools ~372)
  -> complete_payment {}
You are the cashier of a mart.
All items are scanned. Number of items: 4
Proceed to payment when every item is ready, otherwise handed it over to barista or kitchen.
Paid: no
Do not answer in text while a tool call is still needed.
Next step: call switch_persona with barista if there is coffee in basket items that needs to prepared.
  <- complete_payment {"status":"failed","error":"Not ready yet: B1, B2"}

[loop 4] cashier
  sent: 11 messages + 4 tools, 187 words, ~634 tokens (tools ~372)
  -> switch_persona {"persona":"barista"}
You are a barista. Do every step to do of the coffees in the basket.
A step is done by adding ice, milk, sugar, syrup.
Some request may skip several adds-on (hot coffee doesn't have ice, americano doesn't require milk)
Coffees:
- for item id: B1, (basket item CF-LATTE), you need to: adding ice, adding syrup with flavor, add milk or its substitution
  <- switch_persona {"status":"success"}

[loop 5] barista
  sent: 4 messages + 5 tools, 160 words, ~555 tokens (tools ~423)
  -> add_ice {"basketItemId":"B1"}
  -> add_syrup {"basketItemId":"B1","flavor":"vanilla"}
  -> add_milk {"basketItemId":"B1","variant":"oat milk"}
You are a barista. Do every step to do of the coffees in the basket.
Currently, no coffee that needs to be prepared.
No coffee to prepare. Say you need to switch to another role, in the same reply as your switch_persona call.
Next step: call switch_persona with kitchen if there is food in basket items that needs to prepared.
  <- add_ice {"status":"success"}
  <- add_syrup {"status":"success"}
  <- add_milk {"status":"success"}
  log: addIce (basketItemId=B1, basketItemSku=CF-LATTE)
  log: addSyrup (basketItemId=B1, basketItemSku=CF-LATTE, flavor=vanilla)
  log: addMilk (basketItemId=B1, basketItemSku=CF-LATTE, variant=oat milk)

[loop 6] barista
  sent: 7 messages + 5 tools, 173 words, ~597 tokens (tools ~423)
  -> switch_persona {"persona":"kitchen"}
You prepare the food. Do every step to do of the food items in the basket.
A step is done by adding utensil if requested and may require reheating
Food items:
- for item id: B2, (basket item FD-CURRY-BEEF), you need to: add utensil/cutlery of requested, reheat the food
  <- switch_persona {"status":"success"}

[loop 7] kitchen
  sent: 4 messages + 3 tools, 123 words, ~370 tokens (tools ~258)
  -> add_utensil {"basketItemId":"B2","cutlery":"spoon"}
You prepare the food. Do every step to do of the food items in the basket.
A step is done by adding utensil if requested and may require reheating
Food items:
- for item id: B2, (basket item FD-CURRY-BEEF), you need to: reheat the food
  <- add_utensil {"status":"success"}
  log: addUtensil (basketItemId=B2, basketItemSku=FD-CURRY-BEEF, cutlery=spoon)

[loop 8] kitchen
  sent: 4 messages + 3 tools, 119 words, ~365 tokens (tools ~258)
  -> reheat {"basketItemId":"B2"}
You prepare the food. Do every step to do of the food items in the basket.
Currently, no food that needs to be prepared.
No food to prepare. Say you need to switch to another role, in the same reply as your switch_persona call.
Next step: call switch_persona with cashier
  <- reheat {"status":"success"}
  log: reheat (basketItemId=B2, basketItemSku=FD-CURRY-BEEF)

[loop 9] kitchen
  sent: 7 messages + 3 tools, 136 words, ~399 tokens (tools ~258)
  -> switch_persona {"persona":"cashier"}
You are the cashier of a mart.
All items are scanned. Number of items: 4
Proceed to payment when every item is ready, otherwise handed it over to barista or kitchen.
Paid: no
Do not answer in text while a tool call is still needed.
Next step: call complete_payment
  <- switch_persona {"status":"success"}

[loop 10] cashier
  sent: 15 messages + 4 tools, 180 words, ~646 tokens (tools ~372)
  says: I have scanned all four items: one iced latte with oat milk and vanilla syrup, one beef curry rice with a spoon, and two mineral waters. The order is now ready for payment. I will proceed to complete the transaction.

(not finished, reminder 1)
You are the cashier of a mart.
All items are scanned. Number of items: 4
Proceed to payment when every item is ready, otherwise handed it over to barista or kitchen.
Paid: no
Do not answer in text while a tool call is still needed.
Next step: call complete_payment

[loop 11] cashier
  sent: 15 messages + 4 tools, 233 words, ~707 tokens (tools ~372)
  -> complete_payment {}
  log: completePayment

Basket:
  B1: 1 x CF-LATTE (temperature=iced, syrup=vanilla, milk=oat, sugar=none), ready
      [x] adding ice
      [x] adding syrup with flavor
      [x] add milk or its substitution
  B2: 1 x FD-CURRY-BEEF (cutlery=spoon), ready
      [x] add utensil/cutlery of requested
      [x] reheat the food
  B3: 1 x OR-WATER, ready
  B4: 1 x OR-WATER, ready

All items scanned: yes
Paid: yes

LLM calls: 11, ~6518 input tokens in total, ~913 in the largest call

Cashier activity log:
  1. scan (basketItemId=B1, basketItemSku=CF-LATTE)
  2. scan (basketItemId=B2, basketItemSku=FD-CURRY-BEEF)
  3. scan (basketItemId=B3, basketItemSku=OR-WATER)
  4. scan (basketItemId=B4, basketItemSku=OR-WATER)
  5. addIce (basketItemId=B1, basketItemSku=CF-LATTE)
  6. addSyrup (basketItemId=B1, basketItemSku=CF-LATTE, flavor=vanilla)
  7. addMilk (basketItemId=B1, basketItemSku=CF-LATTE, variant=oat milk)
  8. addUtensil (basketItemId=B2, basketItemSku=FD-CURRY-BEEF, cutlery=spoon)
  9. reheat (basketItemId=B2, basketItemSku=FD-CURRY-BEEF)
  10. completePayment
```