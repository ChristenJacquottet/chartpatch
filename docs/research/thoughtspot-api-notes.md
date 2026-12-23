# ThoughtSpot REST API v2: notes from the public docs

All pages were read on **2026-11-04** with `curl` and converted to text. The latest changelog entry at that date was **26.11.0.cl (November 2026)**.

**Sources:** only the public prose pages on developers.thoughtspot.com. I did not open the ThoughtSpot SDK repos, the OpenAPI spec repo, ts-chart-sdk, visual-embed-sdk or mcp-server.

**Playground pages not read:** the REST API v2.0 Playground pages (`/docs/restV2-playground?apiResourceId=...`) render in the browser with JavaScript from the API spec. A plain fetch returns no endpoint content, so I did not read them. **The field-by-field request and response schemas live only in the Playground.** A field that appears only there is marked _not documented in prose_ below.

**One MIT-licensed example:** I read one example from `github.com/thoughtspot/developer-examples` (LICENSE confirmed MIT). It is cited as **secondary evidence**, not as documentation.

The labels below mean:

- **DOC**: stated on a docs page (URL given).
- **DOC-EX**: appears only in a documented example payload.
- **NOT DOC**: not found on the prose pages I read.

## Source pages (all HTTP 200 on 2026-11-04 unless noted)

| Page                                                                | URL                                                                     |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Data APIs                                                           | https://developers.thoughtspot.com/docs/fetch-data-and-report-apis      |
| Report APIs                                                         | https://developers.thoughtspot.com/docs/report-apis                     |
| REST v2 reference (endpoint index + min release)                    | https://developers.thoughtspot.com/docs/rest-apiv2-reference            |
| Get started (headers, status codes, date format)                    | https://developers.thoughtspot.com/docs/rest-apiv2-getstarted           |
| Authentication                                                      | https://developers.thoughtspot.com/docs/api-authv2                      |
| ABAC via RLS (custom token)                                         | https://developers.thoughtspot.com/docs/abac-via-rls-variables          |
| Spotter agent APIs overview                                         | https://developers.thoughtspot.com/docs/spotter-agent-apis              |
| Spotter APIs (rate limits, locale)                                  | https://developers.thoughtspot.com/docs/spotter-api                     |
| Spotter agent conversation APIs                                     | https://developers.thoughtspot.com/docs/spotter-agent-conversation-apis |
| Spotter agent streaming APIs                                        | https://developers.thoughtspot.com/docs/spotter-agent-streaming-apis    |
| Process conversation output                                         | https://developers.thoughtspot.com/docs/process-conversation-output     |
| REST APIs overview (rate limits)                                    | https://developers.thoughtspot.com/docs/rest-apis                       |
| Runtime filters                                                     | https://developers.thoughtspot.com/docs/runtime-filters                 |
| REST v2 changelog                                                   | https://developers.thoughtspot.com/docs/rest-v2-changelog               |
| (404) `search-data-api`, `liveboard-data-api`, `embed-data-restapi` | listed in sitemap but return "Page not found"                           |
| REST tutorial lessons 01–04                                         | `/docs/tutorials/rest-api/lesson-0N`: no data-API response shapes found |

---

## 0. Cross-cutting rules (DOC, rest-apiv2-getstarted)

- **Headers** ("Each API call must include the following headers"):
  - `Authorization: Bearer {access_token}`
  - `Content-Type: application/json`
  - `Accept: application/json`
  - `User-Agent`: "The `User-Agent` header is required for all requests. Most clients will add the `User-Agent` header automatically. However, when making API calls from code, especially .NET, you must add the `User-Agent` header. The `User-Agent` can be any string; for example ... `'User-Agent: <browser>/<browser-version><os/platform>'`."
- **Status codes:**
  - `200`: success, with a body.
  - `204`: success, no body.
  - `400`: bad request.
  - `401`: unauthorized ("Check if you have the required credentials and object access").
  - `403`: forbidden ("Check your access privileges and user account status").
  - `415`: unsupported media type.
  - `500`: internal server error.
  - `429`: rate-limited (documented on the rest-apis page; see §8).
  - `422`: documented only for conversation create (passing both or neither context option).
- **Generic error body:** NOT DOC as a schema. The only hint: "If an API call returns an error in the Playground, you can view the error details by navigating to `root` > `error` > `message` > `debug` in the error response body." This _suggests_ a nesting of `{ error: { message: { debug: ... } } }`, but the docs give no example body. **Treat it as unclear.**
- **Endpoint-specific error bodies:** see §3 (send and stop-response) and §4 (SSE `error` event).
- **Date format in API responses (DOC):**
  - Without Custom Calendar, "the API output shows the date and time data in Epoch time format". The example is a bare number array: `[694252800,702115200,...]`. The values are epoch seconds.
  - With Custom Calendar enabled, values come in the `{"v":{"s":694252800}}` format. The keys mean `v` = value, `s` = start date (epoch), `e` = end date (epoch).
  - Quoted: "If the API implementation in your environment is designed to use the date output in Epoch time format, this change may break your current setup."
  - The page does not say which endpoints this applies to. It sits in the generic "API response" section.
  - The MIT developer-examples script `rest-api/ts-org-inactive-users-cleanup/ts-org-inactive-users-cleanup.py` (secondary) parses `searchdata` COMPACT date cells three ways:
    - as `{"v":{"s":epoch}}`
    - as a number (seconds, or ms if > 1e12)
    - as a `"yyyyMMdd HH:mm:ss"` string
  - **Clients should handle all three shapes.** Only the first two are documented.
- **Identifiers:** the request body accepts "the GUID or name of the object as an identifier".

---

## 1. Data APIs: `answer/data` and `liveboard/data` (also `searchdata`)

Source: fetch-data-and-report-apis. Minimum releases come from rest-apiv2-reference.

| Endpoint                                     | Purpose (DOC)                                                                   | Min release                       |
| -------------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------- |
| `POST /api/rest/2.0/metadata/answer/data`    | "Gets Answer data from ThoughtSpot. You can fetch data for saved Answers only." | Cloud 9.0.0.cl; Software 9.0.1.sw |
| `POST /api/rest/2.0/metadata/liveboard/data` | "Gets details of a Liveboard and its visualizations."                           | Cloud 9.0.0.cl; Software 9.0.1.sw |
| `POST /api/rest/2.0/searchdata`              | search a data source with a query string                                        | Cloud 9.0.0.cl; Software 9.0.1.sw |

**Privileges (DOC):**

- With RBAC enabled, `DATADOWNLOADING` (Can download Data) is required.
- If granular data-download RBAC privileges are enabled, `CAN_DOWNLOAD_DETAILED_DATA` (Can download detailed data) is required instead.
- Object access:
  - answer/data needs at least view access to the saved Answer.
  - liveboard/data needs at least view access to the Liveboard.
  - searchdata needs at least view access to the data source (Model, View or Table).

### Request fields

**Documented** in prose or examples:

| Field                       | Type                             | Applies to                  | Notes                                                                                                                                                                                                                                                                                                      |
| --------------------------- | -------------------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `metadata_identifier`       | string (GUID or name)            | answer/data, liveboard/data | Required: "The API request body must include the name or GUID of the saved Answer / of the Liveboard".                                                                                                                                                                                                     |
| `visualization_identifiers` | array of string (GUIDs or names) | liveboard/data              | Optional: "If `visualization_identifiers` is not specified, the API returns data for all visualizations on the Liveboard."                                                                                                                                                                                 |
| `data_format`               | string enum                      | all three                   | Default `"COMPACT"`. Only `COMPACT` appears on the pages I read. **Other enum values (for example `FULL`) are NOT DOC in prose.**                                                                                                                                                                          |
| `record_offset`             | integer                          | all three                   | Default `0`.                                                                                                                                                                                                                                                                                               |
| `record_size`               | integer                          | all three                   | Default `10`. The docs warn: "Do not set `record_size` to `-1`", and say to specify an explicit size and paginate. Maximum is **100000 rows** per call ("contact ThoughtSpot Customer Support to increase").                                                                                               |
| `runtime_filter`            | object                           | all three                   | Keys `col1`, `op1`, `val1`, then `col2`/`op2`/`val2`, and so on. `valN` may be a string or an array (for example with `CONTAINS`). Operators from runtime-filters: `EQ`, `NE`, `LT`, `LE`, `GT`, `GE`, `CONTAINS`, `BEGINS_WITH`, `ENDS_WITH`, `BW_INC_MAX`, `BW_INC_MIN`, `BW_INC`, `BW`, `IN`, `NOT_IN`. |
| `runtime_sort`              | object                           | all three                   | Keys `sortCol1` (string) and `asc1` (boolean), then `sortCol2`/`asc2`, and so on. Supported on the data endpoints since **9.7.0.cl** (changelog).                                                                                                                                                          |
| `runtime_param_override`    | object                           | all three                   | Keys `param1` (Parameter name) and `paramVal1` (value typed to the Parameter), then `param2`/`paramVal2`. Date and Date List Parameters take epoch time (example `1696932000`). Supported since **9.5.0.cl** (changelog).                                                                                  |
| `transient_content`         | string (JSON-stringified)        | liveboard/data              | Unsaved Liveboard state, obtained via the Visual Embed SDK `HostEvent.getExportRequestForCurrentPinboard`. The docs heading says "transient_pinboard_content" but the sample payload key is `transient_content`. **The docs are inconsistent here.**                                                       |
| `query_string`              | string                           | searchdata                  | For example `"[sales][store]"`.                                                                                                                                                                                                                                                                            |
| `logical_table_identifier`  | string (GUID)                    | searchdata                  | One data source only.                                                                                                                                                                                                                                                                                      |

Example bodies quoted from the docs:

```json
{
  "metadata_identifier": "d084c256-e284-4fc4-b80c-111cb606449a",
  "data_format": "COMPACT",
  "visualization_identifiers": [
    "a9655c18-9855-4a73-9e7b-ff4fb6da334b",
    "bf4c9814-82c1-4ec4-b879-57eae2134cb4",
    "8c46d2b6-94c7-4ba7-a628-6e74e297f973",
    "f6ef5d1f-cddb-4547-8b66-af4d5f4da5ad"
  ]
}
```

The documented pagination defaults are `{ "data_format": "COMPACT", "record_offset": 0, "record_size": 10 }`.

**NOT DOC in prose:**

- Whether `metadata_identifier` must be a GUID or may be a name for answer/data. The docs say "name or GUID".
- Any `include_*` options.

### Response shape

**NOT DOC on any prose page I could read.** None of these field names appears anywhere in the prose docs for these endpoints:

- `contents`
- `column_names`
- `data_rows`
- `returned_data_row_count`
- `available_data_row_count`
- `sampling_ratio`
- `record_offset` / `record_size` in the response
- `visualization_id` / `visualization_name`

They are presumably defined only in the Playground schema, which I did not read (see the scope notes at the top).

Secondary evidence (MIT developer-examples, not docs):

- `ts-org-inactive-users-cleanup.py` reads a `searchdata` COMPACT response as `resp.json().get("contents", [{}])[0].get("data_rows", [])`.
- It indexes each row positionally (`row[0]`, `row[2]`).
- This supports `contents[]` → `data_rows` as an array of arrays for COMPACT. It says nothing about the other fields.

**Recommendation:** confirm the response shape from a live, recorded response (fixture mode) before encoding it in a schema. Do not invent fields.

---

## 2. Report API: `POST /api/rest/2.0/report/answer`

Sources: report-apis and process-conversation-output.

- **Min release:** Cloud 9.0.0.cl; Software 9.0.1.sw.
- **Purpose (DOC):** "Download data from a saved Answer, a pinned Answer on a Liveboard, or a Spotter-generated Answer in PDF, PNG, CSV, or XLSX file format."

**Privileges (DOC):**

- With RBAC disabled, `DATADOWNLOADING` is required.
- With RBAC enabled:
  - `CAN_DOWNLOAD_DETAILED_DATA` is required for PDF, XLSX or CSV.
  - `CAN_DOWNLOAD_VISUALS` is required for PNG.
- At least view access to the Answer.

### Request fields

| Field                                                      | Type                                   | Notes                                                                                                                                                                                                                                            |
| ---------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `metadata_identifier`                                      | string                                 | For a SAVED Answer: the Answer's GUID or name. For PINNED, the docs contradict themselves (see the note after this table). **Omit it for Spotter-generated Answers:** "do not specify the metadata object ID".                                   |
| `type`                                                     | enum `SAVED` (default) \| `PINNED`     | GA in 26.9.0.cl, Early Access in 26.6.0.cl. Omitting it is the same as `SAVED`.                                                                                                                                                                  |
| `session_identifier`                                       | string                                 | The Spotter answer's `session_id`. Used with `generation_number` for Spotter Answers.                                                                                                                                                            |
| `generation_number`                                        | integer                                | The Spotter answer's `gen_no`.                                                                                                                                                                                                                   |
| `file_format`                                              | enum `CSV` \| `XLSX` \| `PNG` \| `PDF` | The defaults are contradictory (see the note after this table).                                                                                                                                                                                  |
| `personalised_view_identifier`                             | string (GUID)                          | Exports a Personalized View of a pinned Answer.                                                                                                                                                                                                  |
| `png_options`                                              | object                                 | `x_resolution` (number, 600–3840, default 2254), `y_resolution` (number, 600–3840, default 1588), `scaling` (integer percent, 80–500). These need Support enablement ("Contact ThoughtSpot Support to enable these settings for PNG downloads"). |
| `runtime_filter`, `runtime_sort`, `runtime_param_override` | object                                 | "The Report API endpoints support the same runtime overrides as the Data API endpoints." The same pagination and 100000-row limits apply. Runtime filters and sort on report/answer since **9.2.0.cl**. Parameter override since 9.5.0.cl.       |
| `regional_settings`                                        | object                                 | Since **10.6.0.cl** (changelog). The attributes named are `currency_format`, `user_locale`, `number_format_locale` and `date_format_locale`. **Their types and allowed values are NOT DOC in prose.**                                            |

**`file_format` default: the docs contradict each other.**

- The Answer Report API section says "The default `file_format` is `CSV`."
- The Spotter subsection says "By default, the API exports this data in PNG file format."
- **Always send `file_format` explicitly.**

**`metadata_identifier` for PINNED: the docs contradict each other.**

- The usage table says "Container ID, represented as `viz_guid` in the TML ... Use container ID (`viz_guid`) as `metadata_identifier`".
- The "Find the metadata identifier" section and the PINNED example say to use the GUID of the _Liveboard_ that contains the pinned Answer.
- **This is unclear.**

Example body for a Spotter Answer, quoted from report-apis:

```json
{
  "file_format": "CSV",
  "session_identifier": "ee077665-08e1-4a9d-bfdf-7b2fe0ca5c79",
  "generation_number": 2
}
```

The process-conversation-output example uses `"session_identifier": "sess-abc-123", "generation_number": 1, "file_format": "CSV"`.

**Supported Spotter sources:**

- report-apis lists `/ai/answer/create`, `/ai/agent/converse/sse` and `/ai/conversation/{id}/converse` as sources.
- process-conversation-output applies the same `session_id` and `gen_no` to the new agent `send` and `send/stream` answer events.
- XLSX and PDF for Spotter Answers have been supported since 26.6.0.cl (EA) and 26.9.0.cl (GA). CSV and PNG were supported before that.

### Response

- The body is a **binary file** in the requested format ("ThoughtSpot returns the data in the specified file format").
- The process-conversation-output example sends `Accept: application/octet-stream`. The report-apis examples send no Accept header.
- Exported Answer files are "automatically named after the Answer title, with the file extension appended". The docs do not say how the name is conveyed; presumably `Content-Disposition`, which is **NOT DOC**.
- report/liveboard files are extensionless, and multi-visualization CSV comes back as a `.zip`.
- HTML rendering is not supported for PDF exports of Answers with tables.
- Data-API note (DOC, process-conversation-output): "Using tokens generated by the Spotter API in a Search Data API request can return invalid column errors ... Instead, use the Answer report API and include the session ID and generation number".
- **Consequence for Chartpatch: no documented JSON-data endpoint takes Spotter `session_id` + `gen_no`. The only documented path to Spotter answer data is report/answer as CSV or XLSX.**

---

## 3. Spotter agent conversation APIs

Source: spotter-agent-conversation-apis. Minimum releases come from rest-apiv2-reference and spotter-agent-apis.

### 3a. `POST /api/rest/2.0/ai/agent/conversation/create`

- **Min release:** Cloud 10.13.0.cl; Software "Not available".
- **Breaking changes in 26.5.0.cl:**
  - `metadata_context` with `AUTO_MODE` or `DATA_SOURCE` was introduced.
  - `data_source` and `guid` were deprecated ("will continue to work until further notice" for 26.2–26.4 integrations).
  - `answer_context` and `liveboard_context` were **removed**.
  - The response now returns `conversation_identifier`.
- **26.10.0.cl** added `analyst_identifier` and the `analyst_id` response field.
- **Privileges and access (DOC):** "at least view access to the data source objects specified". The create page does not name a privilege for create itself. send and send/stream require `CAN_USE_SPOTTER`.
- **Rate limit (DOC, spotter-api):** 10 create requests per user per minute.

**Request body: exactly one of `metadata_context` or `analyst_identifier`.** "Passing both, or neither, is rejected with a `422` error."

```
metadata_context: {
  type: "AUTO_MODE" | "DATA_SOURCE"          // mandatory
  data_source_context: {                       // required when type = DATA_SOURCE
    data_source_identifier?: string            // single source
    data_source_identifiers?: string[]         // multi-source
  }
}
analyst_identifier?: string                    // Spotter Analyst GUID; metadata_context must be omitted
conversation_settings?: {
  enable_contextual_change_analysis?: boolean  // "Enabled by default in 26.2.0.cl and later"
  enable_natural_language_answer_generation?: boolean  // same default note
  enable_reasoning?: boolean                   // same default note
  enable_save_chat?: boolean                   // true adds the conversation to chat history (added 26.7.0.cl)
}
```

- **`spotter_experience_version`: NOT DOC.** It does not appear on any page I read, including the changelog. Do not send it unless it is verified elsewhere.
- **Legacy `metadata_context.data_source` (shape not shown): deprecated in 26.5.0.cl.**

Example requests, quoted:

```json
{
  "metadata_context": { "type": "AUTO_MODE" },
  "conversation_settings": { "enable_save_chat": true }
}
```
```json
{
  "metadata_context": {
    "type": "DATA_SOURCE",
    "data_source_context": { "data_source_identifier": "a1b2c3d4-e5f6-7890-abcd-ef1234567890" }
  },
  "conversation_settings": {}
}
```
```json
{
  "metadata_context": {
    "type": "DATA_SOURCE",
    "data_source_context": {
      "data_source_identifiers": [
        "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
        "b2c3d4e5-f6a7-8901-bcde-f12345678901"
      ]
    }
  },
  "conversation_settings": { "enable_save_chat": true }
}
```

Example response, quoted:

```json
{
  "conversation_id": "wwHQ5j8O8dQC",
  "conversation_identifier": "wwHQ5j8O8dQC",
  "analyst_id": "9f8e7d6c-5b4a-3210-fedc-ba9876543210"
}
```

The response fields are:

- `conversation_identifier`: "Use this for all subsequent message calls."
- `conversation_id`: **Deprecated**, "Returns the same value as `conversation_identifier`".
- `analyst_id`: `null` unless the conversation was started from an Analyst.

The ID is a short opaque string, not a GUID.

### 3b. `POST /api/rest/2.0/ai/agent/conversation/{conversation_identifier}/send` (synchronous)

- **Min release:** Cloud 26.5.0.cl; Software not available.
- **Replaces:** `POST /api/rest/2.0/ai/agent/{conversation_identifier}/converse`, which has been deprecated since 26.5.0.cl.
- **Privileges:** `CAN_USE_SPOTTER`, access to the conversation's metadata object, and access to the conversation session.
- **Rate limit:** 30 per user per minute.
- **Request:**
  - `conversation_identifier`: path, string, required.
  - `messages`: body, **array of strings**, required, at least one. For example `{ "messages": ["Sales in 2025 vs 2024"] }`.
- **Locale (DOC, spotter-api):** if the app is set to "Use browser language", send the `Accept-Language` header. The page names the "Single Answer and Send message APIs".
- **Response:** a JSON **array** of message objects. The types are `text`, `answer` and `error`.
  - `text` items: `{ type: "text", text: string, metadata: {}, internal: {}, agent_context: "" }`.
  - `answer` items, documented example fields:
    - `type: "answer"`
    - `title`
    - `description`
    - `session_id` (GUID)
    - `gen_no` (int)
    - `sage_query` (string, for example `"[sales] [date] = '2025' vs [date] = '2024'"`)
    - `tml_tokens` (string[])
    - `formulas` ([])
    - `parameters` ([])
    - `subqueries` ([])
    - `viz_suggestion` (opaque base64 string, may be `""`)
    - `metadata`: `{ output: "<base64-encoded-protobuf-output>", worksheet_id, chart_type: "KPI" | "BAR" ..., interrupted: boolean, data_awareness_enabled: boolean }`. The second example has only `chart_type` and `worksheet_id`.
    - `internal: {}`
  - Note: in `/send` items, `session_id`, `gen_no` and `sage_query` sit at the **top level** of the answer item. In the SSE stream they sit under `metadata` (see §4).
  - Error item, quoted:

    ```json
    [{ "type": "error", "message": "The conversation session has expired. Please create a new conversation.", "code": "SESSION_EXPIRED" }]
    ```
  - The HTTP status that accompanies this error item is **NOT DOC**.

### 3c. `POST /api/rest/2.0/ai/agent/conversation/{conversation_identifier}/stop-response`

See §5.

### Related endpoints (index only, from rest-apiv2-reference; details not read)

- Saved-conversation management, all Cloud 26.7.0.cl and all requiring `CAN_USE_SPOTTER`:
  - `GET /ai/agent/conversations`
  - `GET /ai/agent/conversations/{id}`
  - `POST .../{id}/update`
  - `DELETE .../{id}/delete`
- Sharing, Cloud 26.9.0.cl.
- Older non-agent endpoints, Cloud 10.4.0.cl:
  - `POST /api/rest/2.0/ai/conversation/create`
  - `POST /api/rest/2.0/ai/conversation/{id}/converse`
  - `POST /api/rest/2.0/ai/answer/create`
  - Their responses include `display_tokens` since 10.6.0.cl.

---

## 4. `POST /api/rest/2.0/ai/agent/conversation/{conversation_identifier}/send/stream` (SSE)

Source: spotter-agent-streaming-apis.

- **Min release:** Cloud 26.5.0.cl; Software not available.
- **Replaces:** `POST /api/rest/2.0/ai/agent/converse/sse`, available from 10.13.0.cl and deprecated since 26.5.0.cl.
- **Privileges:** `CAN_USE_SPOTTER`, access to the metadata object, and access to the conversation session.
- **Rate limit:** 30 per user per minute.

**Request:**

- Path `conversation_identifier`: string.
- Body `messages`: array of strings, at least one.
- The documented curl example _also_ puts `conversation_identifier` in the body, and sends `Accept: application/json`:

```json
{ "conversation_identifier": "h2I_pTGaRQof", "messages": ["Net sales of Jackets"] }
```

The response `Content-Type` (for example `text/event-stream`) is NOT DOC.

### Wire format (DOC)

- Each event is `data: <payload>\n\n`.
- The example section says "Each line has the form `data: [{"type": "…", …}]`, a JSON array of event objects."
- Inconsistency: the "SSE event payload reference" section shows each payload as a **single pretty-printed JSON object**, not an array, and spread over several lines. Those blocks read as illustrative field lists, not literal wire bytes.
- **The parser should accept both an array and a single object per `data:` line.**
- The docs mention no `event:` or `id:` SSE fields.

### Example stream, quoted verbatim from docs

```
data: [{"type":"ack","node_id":"aGxzcFVrtom8"}]
data: [{"type":"conv_title","title":"Sales 2025 vs 2024","conv_id":"-XIi04l5rrof"}]
data: [{"type":"notification","group_id":"cDEsAQbSnd3J","metadata":{"type":"thinking","tool_title":"Analyzing Sales Performance: 2025 vs 2024"},"code":"TOOL_CALL_NOTIFICATION"}]
data: [{"id":"mNAdvy-NK2l6","type":"text-chunk","group_id":"cDEsAQbSnd3J","metadata":{"format":"markdown","type":"thinking"},"content":"\n\nI need to compare sales performance between 2025 and 2024."}]
data: [{"type":"notification","group_id":"m1MTvttEUa7o","code":"nls_start"}]
data: [{"id":"hxWMDP-pgR3B","type":"answer","group_id":"m1MTvttEUa7o","metadata":{"sage_query":"[sales] [date] = '2025' vs [date] = '2024'","session_id":"431adcf9-1328-4d8c-81a1-0faa7fa37ba6","title":"Compare sales for 2025 vs 2024"},"title":"Compare sales for 2025 vs 2024"}]
data: [{"type":"notification","code":"FINAL_RESPONSE_NOTIFICATION"}]
```

On the docs page each event is shown on its own line, without blank lines between them. The prose says each event ends with `\n\n`.

### Phases (DOC)

- Events with `"metadata": { "type": "thinking" }` belong to the thinking phase. "All other events are final output."
- "Every event includes a `group_id`." This is contradicted by the quoted example, where `ack` and `conv_title` have no `group_id`.
- During thinking, each tool call gets its own `group_id`.
- `FINAL_RESPONSE_NOTIFICATION` marks the boundary between thinking and output.
- Output-phase groups contain `text` and `answer` (the "final visualization"). After that, "[stream closes]".
- The docs' phase diagram shows that **`answer` events can also appear during thinking** (`answer (thinking)`). Filter on `metadata.type === "thinking"`.

### Event types and documented fields

These fields are combined from the type list and the payload reference. Every field below is DOC or DOC-EX; nothing is invented.

| type              | fields shown                                                                                                                                                                                            | notes                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ack`             | `type`, `node_id`; reference also shows `group_id`, `id`                                                                                                                                                | "Confirms receipt of the request."                                                                                                                                                                                                                                                                                                                                                          |
| `conv_title`      | `type`, `title`, `conv_id`; reference also shows `group_id`, `id`                                                                                                                                       |                                                                                                                                                                                                                                                                                                                                                                                             |
| `notification`    | `type`, `group_id`, `id`, `code`, `message` (string, may be `""`), `metadata`                                                                                                                           | `metadata.type` is "thinking" or "text". Tool-call metadata has `tool_title`, `tool_code` (for example `"RUNNING_CODE_EXECUTION"`) and `tool_name` (for example `"code_interpreter"`). External MCP tool metadata adds `integration_id` and `integration_name`. The `approval_required` metadata has `request_id`, `integration_id`, `integration_name`, `tool_name` and `annotated_title`. |
| `text`            | `type`, `group_id`, `id`, `content` (markdown string)                                                                                                                                                   | "Complete text block in markdown format."                                                                                                                                                                                                                                                                                                                                                   |
| `text-chunk`      | `type`, `group_id`, `id`, `content`, `metadata: { format: "markdown", type?: "thinking" }`                                                                                                              | "Multiple chunks sharing the same `id` should be appended together to reconstruct the full text item."                                                                                                                                                                                                                                                                                      |
| `answer`          | `type`, `group_id`, `id`, `title`, `metadata`                                                                                                                                                           | `metadata` contains `session_id`, `gen_no` (int), `transaction_id`, `worksheet_id`, `cached` (bool), `is_hidden` (bool), `sage_query` and `title`. "When an `answer` event is received, the `session_id` and `gen_no` fields are returned", and they are used with report/answer. **The quoted example stream's answer has no `gen_no`; only the payload reference shows it.**              |
| `search_datasets` | `type`, `group_id`, `id`, `code` (`search_datasets_start` \| `search_datasets_end`), `metadata`                                                                                                         | At end, `metadata.data_sources[]` has `{worksheet_id, worksheet_name, confidence: "high" \| "low", reasoning}` and `metadata.auto_selected` has the same shape. Only emitted in AUTO_MODE.                                                                                                                                                                                                  |
| `file`            | `type`, `group_id`, `id`, `files[]: {ts_file_id, display_name, file_type, created_at (ISO string)}`, `metadata: {conv_id}`                                                                              |                                                                                                                                                                                                                                                                                                                                                                                             |
| `error`           | `type`, `group_id`, `id`, `code` (for example `"RATE_LIMIT_EXCEEDED"`), `message`, `display_message`                                                                                                    | "In case of failures."                                                                                                                                                                                                                                                                                                                                                                      |
| interrupt         | Listed as `*-interrupt`, "If the generation was stopped mid-stream". The payload reference example has `"type": "notification"` with `"code": "agent-interrupt"` and `"message": "Generation stopped"`. | The docs disagree on whether this is a `type` or a `code`. **Handle both.**                                                                                                                                                                                                                                                                                                                 |

- **`chart_type` and visualization data in SSE `answer` events: NOT DOC.** The SSE reference does not show `chart_type`. The synchronous `/send` example does show `metadata.chart_type`.
- **Row data:** neither the SSE stream nor `/send` returns row data. Data must come via report/answer, as in §2.

**Notification `code` values (DOC table):**

| Code                                           | Meaning                     |
| ---------------------------------------------- | --------------------------- |
| `QH`                                           | query handling started      |
| `TML_GEN`, `TML_GEN_RETRY`                     |                             |
| `ANSWER_GEN`                                   |                             |
| `IDENTIFYING_ATTRIBUTES`                       |                             |
| `PERFORMING_CHANGE_ANALYSIS`                   |                             |
| `PERFORMING_FORECASTING_ANALYSIS`              |                             |
| `SUMMARIZING_RESULTS`                          |                             |
| `TOOL_CALL_NOTIFICATION`                       | thinking phase              |
| `FINAL_RESPONSE_NOTIFICATION`                  | thinking-to-output boundary |
| `search_datasets_start`, `search_datasets_end` |                             |
| `approval_required`                            |                             |

`nls_start` appears in the example stream but is not in the table.

**NOT DOC:**

- How to answer an `approval_required` request. No endpoint is described.
- Stream termination semantics beyond "[stream closes]".
- The HTTP status codes for a stream that fails before it starts.

---

## 5. `POST /api/rest/2.0/ai/agent/conversation/{conversation_identifier}/stop-response`

- **Min release:** Cloud **26.6.0.cl**; Software not available.
- **Request:** path `conversation_identifier` (string, required). "This endpoint does not require a request body."
- **Success:** **204**, no body. "The conversation session remains active after you stop a response, so you can send a new query to the same session immediately."
- **Error, quoted** (the HTTP status is NOT DOC):

```json
{
  "error_code": "CONVERSATION_NOT_FOUND",
  "message": "The specified conversation session does not exist or has expired."
}
```

- **Privileges:** NOT DOC on this page.
- **Stream behavior:** the streaming page implies that a stopped stream emits an interrupt event (§4).

---

## 6. Token endpoints

Sources: api-authv2, rest-apiv2-getstarted and abac-via-rls-variables.

| Endpoint                                 | Min release                    |
| ---------------------------------------- | ------------------------------ |
| `POST /api/rest/2.0/auth/token/full`     | Cloud 9.0.0.cl / SW 9.0.1.sw   |
| `POST /api/rest/2.0/auth/token/object`   | Cloud 9.0.0.cl / SW 9.0.1.sw   |
| `POST /api/rest/2.0/auth/token/custom`   | Cloud 10.4.0.cl / SW 10.7.0.sw |
| `POST /api/rest/2.0/auth/token/validate` | Cloud 9.12.0.cl / SW 10.0.0.sw |
| `POST /api/rest/2.0/auth/token/revoke`   | 9.0.0.cl                       |
| `GET /api/rest/2.0/auth/session/token`   | 9.4.0.cl / 9.5.1.sw            |

**Prerequisite:** `secret_key` requires Trusted Authentication to be enabled, through Develop > Customizations > Security settings or `POST /api/rest/2.0/auth/configure` (26.6.0.cl).

**Privileges:**

- Requesting a token for _another_ user needs "administrator privileges and a `secret_key`".
- Multi-Org tokens need cluster-admin privileges.

### token/full: request (DOC)

- `username`: string, required.
- `password`: string. Basic auth. It fails when MFA is enabled.
- `secret_key`: string. Trusted auth. "When both `password` and `secret_key` are included in the API request, `password` takes precedence."
- `org_id`: **integer**, optional. Defaults to the Primary Org (Org 0).
- `validity_time_in_sec`: integer, optional, **default 300 s** ("5 minutes").
- `auto_create`: boolean. JIT provisioning. Provide `display_name`, `email` and `group_identifiers` (string[]) when creating.
- `scope`: object, Beta, 26.10.0.cl. `{ org_scope: "SPECIFIC_ORGS" | "ALL_MEMBER_ORGS", org_identifiers: string[] }`. It replaces `org_id`. Requests then select the Org with the `X-Org-Selector` header.
- Deprecated:
  - `user_parameters` (since 10.4.0.cl).
  - `jwt_user_options` (since 10.0.0.cl).

### token/object: request (DOC)

- Fields: `username`, `password` or `secret_key`, `org_id` (integer, optional), `validity_time_in_sec` (default 300), `auto_create`, `group_identifiers`, and `scope` (Beta).
- The object field is **`object_id`** (string GUID). **It is not `metadata_identifier`** in these docs.
- The token "grants **read-only** access to the specified object".

### token/custom: request (DOC, abac-via-rls-variables plus examples)

| Field                                        | Notes                                                                                                                                                                                              |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `username`, `secret_key`                     |                                                                                                                                                                                                    |
| `validity_time_in_sec`                       | Example: 300.                                                                                                                                                                                      |
| `persist_option`                             | `REPLACE` \| `APPEND`. `NONE` and `RESET` are legacy and not supported for ABAC via RLS. `REPLACE` was added in 10.5.0.cl.                                                                         |
| `variable_values[]`                          | `{ name: string, values: (string \| number)[] }`. Wildcards are `TS_WILDCARD_ALL` and `TS_WILDCARD_NONE`. "All values are passed into the token as arrays of strings." Supported since 10.15.0.cl. |
| `objects[]`                                  | Optional. `{ type: "LOGICAL_TABLE", identifier: string }`. Only `LOGICAL_TABLE` is supported.                                                                                                      |
| `org_identifier`                             | **String**, optional. If omitted, the token goes to the user's last logged-in Org, or the default Org for new users.                                                                               |
| `auto_create`                                | boolean. The 10.5.0.cl changelog says the default is `true`. For existing users it does not update properties on token/custom.                                                                     |
| `display_name`, `email`, `group_identifiers` | For JIT provisioning.                                                                                                                                                                              |
| `scope`                                      | Beta. `SPECIFIC_ORGS` only.                                                                                                                                                                        |
| Deprecated                                   | `filter_rules` (not available for new configurations since 26.3.0.cl). `parameter_values` (to be deprecated).                                                                                      |

### Token response

These response examples are documented for token/full and token/object:

```json
{
  "token": "{AUTH_TOKEN}",
  "creation_time_in_millis": 1675129264089,
  "expiration_time_in_millis": 1675129564089,
  "scope": { "access_type": "FULL", "org_id": 1, "metadata_id": null },
  "valid_for_user_id": "59a122dc0-38d7-43e7-bb90-86f724c7b602",
  "valid_for_username": "tsUserA"
}
```

- token/object returns `"access_type": "REPORT_BOOK_VIEW"` and `"metadata_id": "<object GUID>"`.
- A multi-Org token's `scope` adds `org_scope` and `org_ids: [{ id: number, name: string }]`. A single-Org token's `scope` has neither.
- **The token/custom response body is NOT DOC on the pages I read.** It is presumably the same shape, but unverified.
- The tokens are compressed JWTs ("ThoughtSpot access tokens are JWTs that are compressed by default").
- Use `Authorization: Bearer <token>`. An expired token returns an error; the status is not specified beyond 401 in general.

---

## 7. Cluster release version

- `GET /api/rest/2.0/system`: "Gets details of the current configuration running on your cluster."
  - Min release: Cloud 9.0.0.cl / SW 9.0.1.sw.
- `GET /api/rest/2.0/system/config`: the 26.2.0.cl changelog says its response "indicates whether SAML or Okta authentication is enabled". It has no row in the reference index under System; the index lists `/system`, `/system/config-overrides` and `/system/config-update`.
- **The field name that carries the release version (for example `release_version`) is NOT DOC on any prose page I read.**
- The only documented `GET /system` response field is `maintenance_schedule` (26.11.0.cl changelog). It is absent when no maintenance is scheduled, and contains:
  - `start_time_in_millis`
  - `duration_in_seconds`
  - `status` (`SCHEDULED` | `AD_HOC`)
  - `type` (`UPGRADE` | `PATCH`)
  - `description`
- **Required privileges for `/system`: NOT DOC in prose.**
- **Recommendation:** capture a live `/system` response and record the actual field name before relying on it.

---

## 8. Errors, rate limits, other notes

**Rate limits (DOC, rest-apis):**

- Cluster level: 100 RPS per client IP across all public APIs, with a burst of 10.
- Async status endpoints: 100 per minute per IP, with a burst of 100.
- Org level: from 26.11.0.cl, 50 RPS per Org when Orgs are enabled. It is independent of the cluster limit.
- A rejected request gets `HTTP/1.1 429 Too Many Requests`. The docs advise exponential backoff.
- **Rate-limit response headers (`Retry-After`, `X-RateLimit-*`): NOT DOC.**

**Spotter per-user limits (DOC, spotter-api):**

| Endpoint    | Limit (per user, per minute) |
| ----------- | ---------------------------- |
| create      | 10                           |
| send        | 30                           |
| send/stream | 30                           |

The SSE `error` example uses the code `RATE_LIMIT_EXCEEDED`.

**Error bodies seen (DOC-EX):**

| Source        | Shape                                                                     |
| ------------- | ------------------------------------------------------------------------- |
| send          | Array item `{type:"error", message, code}`, for example `SESSION_EXPIRED` |
| stop-response | `{error_code, message}`, for example `CONVERSATION_NOT_FOUND`             |
| SSE           | `{type:"error", group_id, id, code, message, display_message}`            |
| Generic       | Only the Playground hint `root > error > message > debug`                 |

**These shapes are not unified. Do not assume one schema.**

**User-Agent:** required on all requests (§0).

**`Accept-Language`:** needed for Spotter when the user or app uses "Use browser language" (§3b).

**Deprecated Spotter endpoints, deprecated since 26.5.0.cl:**

- `POST /ai/agent/converse/sse`
- `POST /ai/agent/{id}/converse`

**Software (self-hosted) availability:** all agent/Spotter endpoints are "ThoughtSpot Software: Not available".

## Gaps that need live verification (fixture capture)

1. The answer/data and liveboard/data response schema:
   - `contents[]`
   - `column_names`
   - `data_rows`
   - `returned_data_row_count`
   - `available_data_row_count`
   - `sampling_ratio`
   - `record_offset` / `record_size`
   - `visualization_id` / `visualization_name`
   - the `data_format` enum values
2. The `GET /api/rest/2.0/system` release-version field name and its required privileges.
3. Whether `spotter_experience_version` exists. It was not found in the docs.
4. The send/stream response `Content-Type` and the exact wire framing: array versus object per `data:` line, and blank-line separators.
5. The token/custom response body.
6. HTTP status codes for the Spotter error bodies.
7. The `report/answer` default `file_format` (the docs contradict each other), and `metadata_identifier` for `type: PINNED` (Liveboard GUID versus `viz_guid`).
8. The types and allowed values of the `regional_settings` attributes.
