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
