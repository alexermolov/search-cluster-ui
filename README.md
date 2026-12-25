# Search Cluster UI

Desktop-клиент для **Elasticsearch**, **OpenSearch**, **Apache Kafka**, **Redis** и **Postman (HTTP-клиент)**: управление
кластерами поиска, просмотр Kafka-топиков и Redis-ключей, редактирование данных, консоли запросов и
отправка HTTP-запросов с коллекциями и импортом/экспортом Postman и cURL.

## Стек

| Слой | Технология | Почему |
|---|---|---|
| Оболочка | Electron 33 | единственный кроссплатформенный desktop-вариант с полноценным Node в main-процессе |
| Язык | TypeScript 5 (strict) | единый язык и типы для main/preload/renderer |
| Renderer | React 18 + Zustand | минимальный, знакомый большинству стек состояния |
| Сборка renderer | Vite 5 | мгновенный HMR, простая конфигурация |
| Сборка main/preload | esbuild | bundle в CJS за миллисекунды, никаких лишних тулзов |
| HTTP к кластерам | `node:https` (только main-процесс) | контроль TLS-верификации и таймаутов без зависимостей |
| Kafka | KafkaJS (только main-процесс) | Kafka-протокол, SASL и TLS без сетевого доступа из renderer |
| Redis | ioredis (только main-процесс) | Standalone, Cluster и Sentinel, TLS и ACL-аутентификация |
| AWS SigV4 | собственная реализация (~60 строк) | не тянем aws-sdk ради одной подписи |
| Хранение подключений | JSON в `userData` + `safeStorage` | пароли шифруются ключами ОС |

Рантайм-зависимости — `react`, `react-dom`, `zustand`, `kafkajs`, `ioredis` и `thrift-parser`.

## Установка

### 1. Зависимости

```bash
npm install
```

> **npm ≥ 11 блокирует postinstall-скрипты по умолчанию.** Если после `npm install` бинарник не появился —
> разрешите скрипты и запустите установку вручную:
> ```bash
> npm install-scripts approve electron
> node node_modules/electron/install.js
> ```
> Если GitHub/CDN недоступен и скачивание падает:
> ```bash
> # cmd
> set ELECTRON_SKIP_BINARY_DOWNLOAD=1 && npm install
> # PowerShell
> $env:ELECTRON_SKIP_BINARY_DOWNLOAD=1; npm install
> ```
> и разместите бинарник вручную (см. п. 2). Можно также попробовать зеркало:
> ```bash
> ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node node_modules/electron/install.js
> ```

### 2. Electron (ручное размещение в node_modules)

Если `npm install` не смог скачать бинарник Electron (он качается с GitHub Releases, а не из npm), сделайте так:

1. **Скачайте zip-архив** под вашу платформу со страницы релизов:
   `https://github.com/electron/electron/releases`
   — файл `electron-v33.4.11-win32-x64.zip` для Windows x64 (версия должна соответствовать установленной в `node_modules/electron/package.json` — сейчас это 33.4.11; для macOS — `darwin-arm64`/`darwin-x64`, для Linux — `linux-x64`).

2. **Распакуйте содержимое архива** в `node_modules\electron\dist\` — так, чтобы `electron.exe` лежал прямо в `dist`:
   ```
   node_modules/electron/dist/electron.exe
   node_modules/electron/dist/*.dll
   node_modules/electron/dist/resources/default_app.asar
   ...
   ```

3. **Создайте файл `node_modules\electron\path.txt`** с одной строкой — именем исполняемого файла:
   ```cmd
   echo electron.exe> node_modules\electron\path.txt
   ```
   (на macOS/Linux — `electron` без расширения)

4. **Проверьте**:
   ```bash
   node -e "console.log(require('electron'))"
   ```
   Должен напечататься путь к существующему `electron.exe`.

Альтернативы:
- **Зеркало** (если доступен npm, но не GitHub): создайте `.npmrc` с
  `electron_mirror=https://npmmirror.com/mirrors/electron/` и запустите `npm install`.
- **Кеш**: можно положить zip в кеш `@electron/get` (`%LOCALAPPDATA%\electron\Cache` на Windows,
  `~/.cache/electron` на Linux) — тогда обычный `npm install` возьмёт архив из кеша.

## Запуск и сборка

```bash
npm run dev        # dev-режим: Vite (renderer, HMR) + esbuild watch (main/preload) + Electron
npm run typecheck  # строгая проверка типов: main/preload и renderer отдельно
npm run build      # прод-сборка в dist/ (esbuild + vite build)
npm run dist:win   # Windows NSIS installer -> release/installer/
npm run package:win # portable Windows app -> release/win/
npm run icons      # пересобрать иконки из build/icon.svg -> build/icon.{png,ico}, src/renderer/public/icon.png
npm start          # запуск собранного приложения
```

В dev-режиме пересборка main/preload автоматически перезапускает приложение.
KafkaJS входит в main bundle через esbuild, поэтому дополнительный runtime-файл или шаг упаковки
для Kafka не требуется. ioredis также включается в main bundle.

## Возможности

- **Подключения**: несколько кластеров; Basic / Bearer (API key) / AWS SigV4 / без аутентификации;
  опции «не проверять TLS» и таймаут; проверка соединения кнопкой Test.
- **Overview**: статус кластера, шардые метрики, версия, таблица нод (роли, heap/RAM/disk).
- **Indices**: список с фильтром; по клику — детали: документы (превью), aliases (чипы с удалением), mappings, settings; управление индексом: delete / open / close, добавление и удаление aliases, reindex в другой индекс (с опциональным расширенным JSON и отчётом).
- **Query**: консоль — индекс-паттерн + тело запроса (query DSL / aggs), Ctrl+Enter — выполнение; результаты в виде таблицы или JSON, пагинация (from/size, выбор размера страницы), подсветка совпадений (highlight), история запросов и сохранённые сниппеты (localStorage), автодополнение полей индекса и ключей query DSL, кнопка Format.
- **Documents**: просмотр и редактирование документа в JSON-редакторе (PUT `_doc/{id}`), создание документа с автогенерацией ID (POST `_doc`), bulk-импорт NDJSON (вставка или выбор файла, отчёт по каждому item: created/updated/failed).
- **Export**: экспорт совпадений запроса в CSV или JSON (PIT/scroll, нативный диалог сохранения файла) из панели Query; при достижении лимита в 100 000 документов экспорт останавливается и показывает предупреждение; редактирование документа прямо из результатов (Edit).
- **Shards**: таблица шардов кластера с фильтром по индексу/ноду и сводкой (primaries / replicas / unassigned).
- **Snapshots**: снапшоты по всем репозиториям — статус, индексы, время и длительность, с фильтром.
- **Kafka**: отдельный Kafka browser с несколькими подключениями, проверкой соединения, списком
  топиков/партиций и consumer groups: можно искать группы, клиентов и топики подписок и открывать
  сообщения топика прямо из списка потребителей. Есть фильтр топиков, создание топиков и постраничная
  загрузка сообщений с начала, с конца или с указанного офсета выбранной партиции: размер страницы
  задаётся в панели, а кнопки Prev/Next пролистывают историю вперёд и назад. Поиск по загруженной выборке отделён от поиска
  по содержимому во всей доступной истории топика: он показывает совпадения
  во время работы и поддерживает отмену. Полный поиск читает все сохранённые записи топика и поэтому
  может занять время на больших топиках. Помимо текстового поиска панель Search поддерживает режим
  **CEL** (Common Expression Language, как в Kafka UI): выражения вроде
  `partition == 0 && value.contains('error')` вычисляются по полям `topic`, `partition`, `offset`,
  `timestamp`/`timestampMs`, `key`, `value` и `headers` как при локальной фильтрации, так и при
  поиске по всей истории; синтаксическая ошибка показывается прямо под полем ввода.
  Можно отправлять события с необязательным key и JSON value;
  JSON подсвечивается в редакторе и при просмотре сообщений. Поддерживаются открытые подключения,
  TLS с проверкой сертификата или без неё, пользовательские CA и клиентские сертификаты, а также
  SASL/PLAIN и SCRAM-SHA-256/SCRAM-SHA-512 (в том числе SASL поверх TLS). Размер страницы
  задаётся в панели. Сообщения отображают partition, offset,
  timestamp, key, value и headers.
  Бинарные значения можно декодировать по сохранённым профилям: Thrift (Binary/Compact), Avro и
  Protobuf. Формат выбирается в панели Decode, затем профиль, а у сообщения — кнопка Decode.
  Сжатие: поддерживаются gzip и snappy (xerial framing, совместимо с Java-клиентом Kafka).
  Сообщения, сжатые LZ4 или ZSTD, прочитать нельзя — в kafkajs нет их кодеков, поэтому при чтении
  будет явная ошибка. Декодирование Avro/Protobuf/Thrift работает с сырыми байтами сообщения и не
  отбрасывает 5-байтовый префикс Confluent Schema Registry автоматически.
- **Redis**: отдельный браузер для Standalone, Cluster и Sentinel с сохранёнными подключениями,
  ACL-пользователем/паролем, TLS и проверкой соединения. Поиск ключей выполняется через `SCAN`,
  доступны просмотр и создание/редактирование/удаление String, Hash, List, Set и Sorted Set,
  настройка TTL, просмотр Stream, консоль Redis-команд и краткая информация о сервере и базах данных.
  Для крупных результатов просмотр коллекций ограничен 1 000 значениями и отключает редактирование
  частичной выборки; список ключей виртуализирован и ограничен 5 000 загруженными ключами.
- **Postman**: отдельный HTTP-клиент с коллекциями запросов (папки и запросы, переименование,
  дублирование, поиск и drag-and-drop перемещение/переупорядочивание, автопересохранение).
  Для коллекций и папок доступны описание, переменные, auth, scripts и настройки TLS/таймаута;
  запросы наследуют auth и настройки, а collection/folder pre-request и post-response scripts
  выполняются перед scripts запроса. Редактор запроса: метод, URL, параметры, заголовки, тело
  (none / raw JSON/text/XML/HTML / x-www-form-urlencoded / form-data / GraphQL), авторизация
  (Bearer, Basic, API-ключ в заголовке или query), отключение проверки TLS и таймаут.
  Поддержаны активные environments с переменными, persistent cookie jar и история отправленных
  запросов с восстановлением запроса. Переменные environment имеют приоритет над collection и global
  scopes, cookies учитывают domain, path и secure-флаг, а при редиректе на другой origin токены
  авторизации и cookies не передаются на новый сервер.
  Отправка выполняется в main-процессе через `node:http`/`https` с отслеживанием редиректов,
  распаковкой gzip/deflate/br, ограничением ответа 20 МБ и возможностью отмены. Панель ответа
  содержит вкладки Body, Cookies, Headers, Request, Test Results и Response Timing — с красивым
  JSON, превью бинарных/изображений, отправленным запросом, результатами `pm.test` и разбивкой
  задержек (DNS, TCP, TLS, TTFB, загрузка). Тело ответа можно скопировать или сохранить в файл.
  Редактор запроса генерирует примеры кода на JavaScript (fetch), Python (requests), PowerShell,
  Go и в виде сырого HTTP, которые можно скопировать или сохранить в файл.
  Импорт и экспорт **коллекций Postman v2.1** (JSON, включая collection/folder auth, scripts,
  variables и descriptions, в том числе мультивыбор файлов); настройки TLS/таймаута запроса
  сохраняются через стандартные поля Postman (`timeout`, `protocolProfileBehavior.strictSSL`)
  и собственное расширение `settings`, поэтому переживают обмен с Postman. Импорт
  **OpenAPI / Swagger** (JSON или YAML) конвертирует спецификацию в коллекцию: `baseUrl`
  из `servers`/`host`, запросы сгруппированы по тегам, параметры path/query/header, тела
  запросов и схемы безопасности переносятся в поля редактора.
  Импорт из **cURL** с раскладкой метода/URL/заголовков/тела/авторизации по полям и экспорт
  команды **cURL для Windows** (`curl.exe`, `^`-переносы) с копированием в буфер или сохранением в файл.
- **WebSocket**: отдельный клиент (кнопка WebSocket в шапке Postman) — подключение к `ws://`/`wss://`,
  произвольные заголовки, отключение проверки TLS, отправка текстовых сообщений и лента
  полученных/отправленных сообщений с pretty-print JSON и пометкой base64 для бинарных кадров.
  Соединение держится в main-процессе (пакет `ws`), события передаются в renderer через IPC,
  а при закрытии диалога сокет корректно освобождается.

## Безопасность

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` — рендерер изолирован.
- Рендерер **никогда** не ходит в сеть сам: только IPC → main → кластер.
- Весь IPC-интерфейс перечислен явно в `src/shared/ipc.ts` и `src/preload/index.ts`.
- CSP в проде: без remote-скриптов; в dev meta-тег снимается (иначе React-refresh не работает).
  `worker-src blob:` и `'unsafe-eval'` разрешают запуск пользовательских скриптов Postman
  в Web Worker: воркер создаётся из Blob-URL и наследует CSP документа.
- Пароли шифруются через `safeStorage` (ключи ОС). Если ОС-хранилище недоступно — base64-fallback
  (помечено в файле, лучше включить шифрование). При редактировании подключения секреты
  расшифровываются и передаются в рендерер по IPC — это осознанный компромисс локального
  desktop-приложения.
- Коллекции Postman хранятся обычным JSON-файлом в `userData` (без шифрования): они по своей сути
  предназначены для экспорта в файлы Postman, поэтому токены и ключи в запросах не шифруются.

## Архитектура

См. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — слои, IPC-контракт и точки расширения
(новый flavor кластера, новая панель, новый канал IPC).

## CI: вендинг Electron

Раннеры GitLab CI не могут установить Electron обычным путём:

- npm-тарболл `electron` блокируется CodeScoring на Nexus (403);
- бинарник с GitHub Releases / зеркал недоступен с раннера (нет внешней сети).

Поэтому оба артефакта **один раз** загружаются в Generic Package Registry
этого проекта, а в CI их ставит `scripts/ci-setup-electron.mjs`:

| Артефакт | Package name | Версия | Файл |
|---|---|---|---|
| npm-пакет electron (типы, `package.json`) | `vendor-npm` | версия electron, напр. `33.4.11` | `electron-<ver>.tgz` |
| win32-x64 рантайм (`dist/`) | `vendor-electron` | версия electron | `electron-win32-x64-<ver>.tar.gz` |

### Одноразовая загрузка (с машины с доступом)

На Windows всё то же самое делает один скрипт: `scripts/upload-electron-vendor.ps1`
(см. комментарий в начале скрипта). Ниже — то же самое вручную, для любой платформы.

Нужен токен с правом `write_repository` (Personal/Project Access Token).
Project ID — из настроек проекта (Settings → General).

```bash
VER=33.4.11   # должна совпадать с версией electron в package-lock.json (packages."node_modules/electron".version)
PID=<project-id>
GITLAB=https://gitlab.services.mts.ru

# 1. npm-тарболл — восстанавливаем из локального node_modules/electron
#    (Nexus отдаёт electron с 403 везде — CodeScoring блокирует и рабочие машины;
#    npm-тарболл electron — это просто папка package/ с теми же файлами)
STAGE=$(mktemp -d)/package
mkdir -p "${STAGE}"
cp -r node_modules/electron/. "${STAGE}/"
rm -rf "${STAGE}/dist" "${STAGE}/path.txt" "${STAGE}/node_modules"
tar -C "$(dirname "${STAGE}")" -czf "electron-${VER}.tgz" package

# 2. win32-рантайм из локального node_modules/electron/dist
tar -C node_modules/electron -czf "electron-win32-x64-${VER}.tar.gz" dist

# 3. Загрузка в Package Registry
curl --header "PRIVATE-TOKEN: <token>" --upload-file "electron-${VER}.tgz" \
  "${GITLAB}/api/v4/projects/${PID}/packages/generic/vendor-npm/electron/${VER}/electron-${VER}.tgz"

curl --header "PRIVATE-TOKEN: <token>" --upload-file "electron-win32-x64-${VER}.tar.gz" \
  "${GITLAB}/api/v4/projects/${PID}/packages/generic/vendor-electron/electron/${VER}/electron-win32-x64-${VER}.tar.gz"
```

### Обновление версии Electron

1. Обновите `devDependencies.electron` в `package.json` (локально `npm install`).
2. Повторите загрузку артефактов с новым `VER` (см. выше).
3. Скрипт `ci-setup-electron.mjs` сам возьмёт версию из `package-lock.json` —
   в CI ничего менять не нужно.

### Как это работает в CI

`scripts/ci-setup-electron.mjs`:

1. удаляет `electron` из `package.json` (чтобы npm не качал его через Nexus);
2. ставит остальные зависимости (`npm install`, lockfile соблюдается);
3. скачивает npm-тарболл electron из Package Registry и распаковывает
   в `node_modules/electron` (нужен для `typecheck` и `package-win.mjs`);
4. с флагом `--runtime` дополнительно распаковывает win32-рантайм
   в `node_modules/electron/dist` + создаёт `path.txt`.
