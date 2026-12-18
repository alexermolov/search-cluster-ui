# Полный гайд по CEL с примерами

> CEL (Common Expression Language) — язык выражений, который используется для фильтрации, валидации и преобразования данных. В `search-cluster-ui` он применяется в правилах фильтрации событий.

---

## 1. Переменные и пути

Корневым объектом выражения обычно является `value` (или `request`, в зависимости от контекста).

```cel
// Простое поле
value.type

// Вложенный путь (dot-notation)
value.data.orderItem.product.productConfiguration.services

// Если в data лежит JSON-объект, обращение как к полям
value.data.orderItem.state == "COMPLETED"
```

---

## 2. Литералы

| Тип | Пример |
|-----|--------|
| Строка | `"hello"`, `'hello'` |
| Целое число | `42`, `-7` |
| Беззнаковое целое | `42u` |
| Дробное | `3.14`, `-0.5` |
| Булево | `true`, `false` |
| Null | `null` |
| Список | `["a", "b", "c"]` |
| Карта (map) | `{"key": "value", "num": 1}` |
| Байты | `b"hello"` |

---

## 3. Операторы

### Арифметика
```cel
1 + 2          // 3
10 - 3         // 7
4 * 5          // 20
10 / 3         // 3 (целочисленное деление)
10.0 / 3.0     // 3.333...
10 % 3         // 1
-5             // -5
```

### Сравнение
```cel
5 == 5         // true
5 != 3         // true
5 > 3          // true
5 >= 5         // true
3 < 5          // true
3 <= 3         // true
```

> **Важно:** для строк работает лексикографическое сравнение: `"apple" < "banana" // true`

### Логические
```cel
true && false  // false (и)
true || false  // true  (или)
!true          // false (не)
```

> **Короткое замыкание:** если в `&&` левая часть `false`, правая не вычисляется.  
> Если в `||` левая часть `true`, правая не вычисляется.

### Тернарный оператор
```cel
value.data.orderItem.state == "COMPLETED" ? "done" : "pending"
```

### Проверка вхождения (`in`)
```cel
"apple" in ["apple", "banana"]          // true
5 in [1, 2, 3, 5]                       // true
"key" in {"key": "value"}               // true (проверяет ключи)
"orderItem" in value.data               // true
```

---

## 4. `size()` — метод и глобальная функция

**Вот почему в документации есть оба варианта.**

| Запись | Что делает | Пример |
|--------|-----------|--------|
| `list.size()` | Метод: вернуть длину списка | `[1, 2, 3].size()` → `3` |
| `size(list)` | Функция: вернуть длину списка | `size([1, 2, 3])` → `3` |
| `string.size()` | Метод: вернуть длину строки | `"hello".size()` → `5` |
| `size(string)` | Функция: вернуть длину строки | `size("hello")` → `5` |
| `map.size()` | Метод: вернуть количество ключей | `{"a": 1}.size()` → `1` |
| `size(map)` | Функция: то же самое | `size({"a": 1})` → `1` |

### Примеры на реальных данных
```cel
// Сколько сервисов в продукте?
value.data.orderItem.product.productConfiguration.services.size()
size(value.data.orderItem.product.productConfiguration.services)

// Оба варианта эквивалентны и вернут 1 для события с одним сервисом

// Строковые поля — тоже имеют size()
value.features.size()          // 11 (длина строки "testFeature")
size(value.features)           // 11

// Карта
{"a": 1, "b": 2}.size()      // 2
size({"a": 1, "b": 2})        // 2
```

### Распространённая ошибка
```cel
// ❌ НЕПРАВИЛЬНО: size(1) — метод/функция ожидает аргумент-список/строку/карту
list.size(1)                   // ошибка компиляции
size(list, 1)                  // ошибка компиляции

// ✅ ПРАВИЛЬНО: проверить, что ровно 1 элемент
list.size() == 1
size(list) == 1

// ✅ Или больше 0
list.size() > 0
size(list) > 0
```

---

## 5. `has()` — проверка существования поля

`has(x.y.z)` проверяет, **существует ли путь** в объекте. Это не то же самое, что `x.y.z != null` — если поля нет вообще, `x.y.z` вызовет ошибку.

```cel
// ✅ Правильно: проверить наличие поля перед использованием
has(value.data.orderItem.product.productConfiguration)

// ❌ Ошибка: если productConfiguration нет, выражение упадёт
value.data.orderItem.product.productConfiguration.services.size() > 0

// ✅ Безопасно
has(value.data.orderItem.product.productConfiguration) &&
value.data.orderItem.product.productConfiguration.services.size() > 0
```

### `has()` на вложенных полях
```cel
has(value.data)                          // true
has(value.data.orderItem)                // true
has(value.data.orderItem.unknownField)   // false
has(value.nonexistent)                   // false
```

### `has()` не работает с динамическими ключами
```cel
// ❌ Ошибка: has() принимает только литерал-идентификатор, не переменную
has(value.data[key])

// ✅ Вместо этого используйте `in`:
key in value.data
```

---

## 6. Типовые преобразования (`int`, `double`, `string`, `bool`, `uint`)

Все эти функции существуют только в **функциональной** форме (не методы).

| Функция | Из чего | Пример | Результат |
|---------|---------|--------|-----------|
| `int(x)` | строка, double, bool, timestamp... | `int("42")` | `42` |
| `uint(x)` | как int, но без знака | `uint(42)` | `42u` |
| `double(x)` | строка, int | `double("3.14")` | `3.14` |
| `string(x)` | число, bool, timestamp, duration... | `string(42)` | `"42"` |
| `bool(x)` | строка | `bool("true")` | `true` |
| `bytes(x)` | строка | `bytes("hello")` | `b"hello"` |

### Примеры
```cel
// Строка → число
int("123")                       // 123
int("-5")                        // -5

// Дробное → целое (округление вниз)
int(3.99)                        // 3

// Булево → число
int(true)                        // 1
int(false)                       // 0

// Число → строка
string(42)                       // "42"
double(42)                       // 42.0
string(3.14)                     // "3.14"

// timestamp → Unix-seconds
int(timestamp("2026-12-15T13:18:41Z"))   // 1702646321
```

---

## 7. Строковые функции

| Метод / функция | Описание | Примеры |
|-----------------|----------|---------|
| `s.size()` | Длина строки | `"hello".size()` → `5` |
| `s.startsWith(prefix)` | Начинается ли с... | `"hello".startsWith("he")` → `true` |
| `s.endsWith(suffix)` | Заканчивается ли на... | `"hello".endsWith("lo")` → `true` |
| `s.contains(substr)` | Содержит подстроку | `"hello".contains("ell")` → `true` |
| `s.matches(regex)` | Регулярное выражение | `"abc123".matches("[a-z]+[0-9]+")` → `true` |
| `s.replace(old, new)` | Замена подстроки | `"hello".replace("l", "z")` → `"hezzo"` (первая найденная) |
| `s.replace(old, new, N)` | Замена N вхождений | `"hello".replace("l", "z", 1)` → `"hezlo"` |
| `s.substring(start)` | Подстрока от start | `"hello".substring(2)` → `"llo"` |
| `s.substring(start, end)` | Подстрока [start, end) | `"hello".substring(1, 4)` → `"ell"` |
| `s.split(sep)` | Разделить | `"a,b,c".split(",")` → `["a", "b", "c"]` |
| `s.join(list)` | Объединить | `",".join(["a", "b"])` → `"a,b"` |
| `s.trim()` | Убрать пробелы | `"  hi  ".trim()` → `"hi"` |
| `s.upperAscii()` | Верхний регистр | `"hello".upperAscii()` → `"HELLO"` |
| `s.lowerAscii()` | Нижний регистр | `"HELLO".lowerAscii()` → `"hello"` |

> **Обратите внимание:** `upper()` и `lower()` в «стандартном» CEL могут отсутствовать; в реализациях часто используют `upperAscii()` / `lowerAscii()`.

### Примеры на реальных данных
```cel
// Тип события начинается с "ru.mts.ep.ordering."
value.type.startsWith("ru.mts.ep.ordering.")

// Корреляционный ID заканчивается на "8a0"
value.correlationid.endsWith("8a0")

// Фича содержит "test"
value.features.contains("test")

// Преобразовать статус в нижний регистр
value.data.orderItem.state.lowerAscii() == "completed"
```

---

## 8. Функции списков (массивов)

| Метод / функция | Описание | Примеры |
|-----------------|----------|---------|
| `list.size()` | Количество элементов | `[1, 2].size()` → `2` |
| `list.isEmpty()` | Пуст ли список | `[].isEmpty()` → `true` |
| `list[i]` | Индексация | `["a", "b"][1]` → `"b"` |
| `list.get(i, default)` | Безопасная индексация | `["a"].get(5, "none")` → `"none"` |
| `list.slice(start, end)` | Подсписок | `[1, 2, 3, 4].slice(1, 3)` → `[2, 3]` |
| `list.concat(other)` | Конкатенация | `[1, 2].concat([3, 4])` → `[1, 2, 3, 4]` |

### Макросы для списков (самое мощное)

Все макросы принимают переменную-итератор и выражение.

#### `exists` — хотя бы один элемент удовлетворяет условию
```cel
// Есть ли в services сервис с определённым ID?
value.data.orderItem.product.productConfiguration.services.exists(s,
  s.serviceSpecification.id == "87a0e944-5bf1-4e57-bc67-50492e55079f"
)

// В массиве есть хотя бы одно число больше 5?
[1, 2, 8, 3].exists(x, x > 5)   // true

// В массиве строк есть слово "test"?
["foo", "test", "bar"].exists(s, s.contains("test"))   // true
```

#### `all` — все элементы удовлетворяют условию
```cel
// Все числа положительные?
[1, 2, 3].all(x, x > 0)          // true
[1, -2, 3].all(x, x > 0)         // false

// Все сервисы имеют serviceSpecification.id?
value.data.orderItem.product.productConfiguration.services.all(s,
  has(s.serviceSpecification) && has(s.serviceSpecification.id)
)
```

#### `exists_one` — **ровно один** элемент удовлетворяет условию
```cel
// Ровно одно число > 3?
[1, 2, 5, 1].exists_one(x, x > 3)   // true (только 5)
[1, 2, 5, 6].exists_one(x, x > 3)   // false (5 и 6)
```

#### `filter` — отобрать элементы
```cel
// Получить только сервисы, у которых ID совпадает
value.data.orderItem.product.productConfiguration.services.filter(s,
  s.serviceSpecification.id == "87a0e944-5bf1-4e57-bc67-50492e55079f"
)

// Отобрать чётные числа
[1, 2, 3, 4, 5].filter(x, x % 2 == 0)   // [2, 4]
```

#### `map` — преобразовать каждый элемент
```cel
// Получить список всех ID сервисов
value.data.orderItem.product.productConfiguration.services.map(s,
  s.serviceSpecification.id
)

// Удвоить числа
[1, 2, 3].map(x, x * 2)          // [2, 4, 6]

// Преобразовать строки в длины
["a", "bb", "ccc"].map(s, s.size())   // [1, 2, 3]
```

### `in` для списков
```cel
5 in [1, 2, 3, 5]                // true
"foo" in ["bar", "baz"]          // false
```

---

## 9. Функции карт (maps / JSON-объекты)

| Метод / функция | Описание | Примеры |
|-----------------|----------|---------|
| `map.size()` | Количество ключей | `{"a": 1}.size()` → `1` |
| `map[key]` | Доступ по ключу | `{"a": 1}["a"]` → `1` |
| `map[key]` | С точечной нотацией | `{"a": 1}.a` → `1` |
| `map.get(key, default)` | Безопасный доступ | `{"a": 1}.get("b", 0)` → `0` |
| `key in map` | Проверка ключа | `"a" in {"a": 1}` → `true` |

```cel
// Проверить, что в data.orderItem есть поле state
"state" in value.data.orderItem

// Получить значение с дефолтом
value.data.orderItem.product.productConfiguration.general.get("name", "no-name")
```

---

## 10. Timestamp и Duration

### Timestamp
```cel
timestamp("2026-12-15T13:18:41.638Z")
timestamp("2026-12-15T13:18:41Z")

// Получить из строки поля
timestamp(value.time)

// Сравнение
value.time > timestamp("2026-12-15T00:00:00Z")
```

### Duration
```cel
duration("1h")                   // 1 час
duration("30m")                  // 30 минут
duration("10s")                  // 10 секунд
duration("500ms")                // 500 миллисекунд
```

### Операции с timestamp
```cel
// Разница между двумя timestamp — даёт duration
timestamp("2026-12-15T13:18:41Z") - timestamp("2026-12-15T13:00:00Z")
// → duration("18m41s")

// Добавить duration к timestamp
timestamp("2026-12-15T13:18:41Z") + duration("1h")
// → timestamp("2026-12-15T14:18:41Z")

// timestamp → Unix-seconds
int(timestamp("2026-12-15T13:18:41Z"))    // 1702646321

// timestamp → год/месяц/день
timestamp("2026-12-15T13:18:41Z").getFullYear()   // 2026
```

### Методы timestamp
```cel
ts.getFullYear()        // год (2026)
ts.getMonth()           // месяц (0-11)
ts.getDayOfMonth()      // день месяца (1-31)
ts.getHours()           // часы (0-23)
ts.getMinutes()         // минуты (0-59)
ts.getSeconds()         // секунды (0-59)
ts.getDayOfWeek()       // день недели (0=воскресенье)
```

---

## 11. `type()` — проверка типа

```cel
type(42)                 // int
type(3.14)               // double
type("hello")            // string
type(true)               // bool
type([1, 2])             // list
type({"a": 1})           // map
type(timestamp("..."))   // google.protobuf.Timestamp (или timestamp)
type(b"hello")           // bytes
```

Используется, когда нужно убедиться в типе `<any>`:
```cel
type(value.data.orderItem.totalPrice.amount.amount) == string
```

---

## 12. Безопасная навигация: комбинация `has()` + макросов

### Задача: проверить, что в событии есть хотя бы один сервис
```cel
// ❌ Опасно: если productConfiguration или services отсутствуют — ошибка
value.data.orderItem.product.productConfiguration.services.size() > 0

// ✅ Безопасно
has(value.data.orderItem.product.productConfiguration) &&
has(value.data.orderItem.product.productConfiguration.services) &&
value.data.orderItem.product.productConfiguration.services.size() > 0
```

### Задача: найти сервис с определённым ID
```cel
// ✅ Безопасная версия с проверками
has(value.data.orderItem.product.productConfiguration) &&
has(value.data.orderItem.product.productConfiguration.services) &&
value.data.orderItem.product.productConfiguration.services.exists(s,
  has(s.serviceSpecification) &&
  s.serviceSpecification.id == "87a0e944-5bf1-4e57-bc67-50492e55079f"
)
```

### Задача: проверить, что все `optionalAttributes` имеют ключ `subscriberRegion`
```cel
has(value.data.orderItem.optionalAttributes) &&
value.data.orderItem.optionalAttributes.all(attr,
  has(attr.key) && has(attr.value)
)
```

---

## 13. Примеры фильтров на реальных событиях

### 13.1. Фильтр по типу события и channel ID
```cel
value.type == "ru.mts.ep.ordering.item.completed" &&
value.data.order.channel.id == "2887339c-2d78-4a54-91be-39ea55bc012e"
```

### 13.2. Фильтр по MSISDN (последние цифры)
```cel
value.data.order.customer.msisdn.endsWith("00176")
```

### 13.3. Фильтр по статусу и наличию сервисов
```cel
value.data.orderItem.state == "COMPLETED" &&
value.data.orderItem.action == "ADD" &&
has(value.data.orderItem.product.productConfiguration) &&
has(value.data.orderItem.product.productConfiguration.services) &&
value.data.orderItem.product.productConfiguration.services.size() > 0
```

### 13.4. Фильтр: продукт имеет ровно один сервис
```cel
has(value.data.orderItem.product.productConfiguration) &&
has(value.data.orderItem.product.productConfiguration.services) &&
value.data.orderItem.product.productConfiguration.services.size() == 1
```

### 13.5. Фильтр: событие за определённый период
```cel
value.time >= timestamp("2026-12-15T00:00:00Z") &&
value.time <  timestamp("2026-12-16T00:00:00Z")
```

### 13.6. Фильтр: correlationid из списка
```cel
value.correlationid in [
  "be48dbb3-e240-4203-4d9d-423e8e7498a0",
  "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
]
```

### 13.7. Фильтр: наличие relationship с кодом `adds`
```cel
has(value.data.orderItem.product.productRelationships) &&
value.data.orderItem.product.productRelationships.exists(r,
  has(r.code) && r.code == "adds"
)
```

### 13.8. Фильтр: продукт имеет определённый `productSpecification.id`
```cel
has(value.data.orderItem.product.productSpecification) &&
value.data.orderItem.product.productSpecification.id == "5ac6c278-fb44-4a08-8361-d847b7a006c7"
```

---

## 14. Типовые ошибки и их исправление

| Ошибка | Что не так | Исправление |
|---|---|---|
| `size(1)` | `size` не принимает число как аргумент для сравнения | `list.size() == 1` или `size(list) == 1` |
| `"5" + 3` | Нельзя складывать строку и число | `int("5") + 3` или `"5" + string(3)` |
| `value.unknownField` | Поле не существует | `has(value.unknownField)` или проверить имя поля |
| `list[5]` на списке из 2 элементов | Индекс вне диапазона | `list.get(5, "default")` или проверить `list.size()` |
| `x > 5` где `x` — строка | Несравнимые типы | `int(x) > 5` или `x > "5"` (лексикографически) |
| `value.data.field.exists(f, f > 0)` | `exists` без проверки что это список | Убедиться что `has(value.data.field)` и это массив |
| `s.upper()` | Функции `upper()` может не быть | `s.upperAscii()` или `s.lowerAscii()` |
| `list.size() == null` | `size()` всегда возвращает `int`, не `null` | `list.isEmpty()` или `list.size() == 0` |

---

## 15. Короткая шпаргалка

```cel
// Проверка поля
has(value.data.orderItem)

// Размер
value.data.orderItem.product.productConfiguration.services.size()

// Не пусто
list.size() > 0
!list.isEmpty()

// Проверка вхождения
"apple" in ["apple", "banana"]
"key" in {"key": "value"}

// Итерация по списку
list.exists(x, x > 5)
list.all(x, x > 0)
list.filter(x, x % 2 == 0)
list.map(x, x * 2)

// Строки
s.contains("substr")
s.startsWith("prefix")
s.endsWith("suffix")
s.matches("regex")
s.split(",")
s.substring(0, 5)
s.lowerAscii()
s.upperAscii()

// Преобразования
int("42")
double("3.14")
string(42)
bool("true")

// Дата/время
timestamp("2026-12-15T13:18:41Z")
duration("1h30m")
```

---

## Ссылки

- [Официальная спецификация CEL](https://github.com/google/cel-spec)
- [Стандартная библиотека CEL](https://github.com/google/cel-go/blob/master/ext/README.md)
