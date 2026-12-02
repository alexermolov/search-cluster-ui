# CEL filter

Switch the search mode to **CEL** to filter Kafka messages with a
[Common Expression Language](https://github.com/google/cel-spec) expression,
similar to the CEL filter in Kafka UI. The expression is evaluated against every
message while the topic history is scanned, and against the already-loaded
messages for local filtering.

## Fields

| Field | Type | Description |
| --- | --- | --- |
| `topic` | string | Topic name |
| `partition` | int | Partition index |
| `offset` | int | Message offset |
| `timestamp` | int / null | Message timestamp in epoch milliseconds |
| `timestampMs` | int / null | Alias of `timestamp` |
| `key` | string / null | Decoded message key |
| `value` | string / null | Decoded message value |
| `headers` | map | Header name → decoded value |

## JSON payload fields

When `value` or `key` holds a JSON object or array, member and index access
reach into the parsed payload, so its fields can be compared directly. The raw
string is still used by the string methods below (`value.contains(...)` keeps
searching the original text).

```cel
value.status == 'error'
value.customer.id > 100
value.items[0].name == 'first'
key.tenantId == 'acme'
```

## Autocompletion

While editing an expression, suggestions are drawn from the messages that are
already loaded: `value.<field>`, `value['<field>']`, `headers['<name>']`, plus
the built-in identifiers, functions and methods. JSON keys that are not valid
identifiers (for example `customer-id`) are inserted with bracket notation.
Focusing an empty expression lists every available item, so the dropdown also
works as a command palette. Each row carries a marker on the right:

| Marker | Kind |
| --- | --- |
| ▤ | payload field (`value.…`, `key.…`) |
| ◆ | system variable (`topic`, `partition`, …) |
| ƒ | search function / method |
| ≡ | literal (`true`, `false`, `null`) |
| # | header |

Press **Tab** or **Enter** to accept, the arrow keys to move, **Esc** to dismiss.
The editor validates the expression and previews how many loaded messages match.
Use **Search history** to scan the selected topic beyond the messages already
loaded.

## Operators

`==`, `!=`, `<`, `<=`, `>`, `>=`, `&&`, `||`, `!`, `in`, `+`, `-`, `*`, `/`,
`%`, and the ternary `condition ? whenTrue : whenFalse`.

## Methods

| Receiver | Methods |
| --- | --- |
| string | `contains(s)`, `startsWith(s)`, `endsWith(s)`, `matches(regex)`, `size()`, `lowerAscii()`, `upperAscii()` |
| list | `size()`, `contains(x)` |
| map | `size()`, `keys()`, `containsKey(name)` |

## Functions

`size(x)`, `has(x)`, `int(x)`, `double(x)`, `string(x)`, `lower(x)`, `upper(x)`.

Methods called on a missing value (for example `key.contains(...)` when the key
is `null`) evaluate to `false`, so null checks are not always required.

## Examples

```cel
partition == 0
```

```cel
offset > 1000 && offset <= 2000
```

```cel
value.contains('error') && !value.contains('retry')
```

```cel
key.startsWith('user-') || headers['source'] == 'billing'
```

```cel
has(headers.traceId) && headers.traceId.matches('^[0-9a-f]{16}$')
```

```cel
value.matches('timeout') && partition in [0, 1]
```
