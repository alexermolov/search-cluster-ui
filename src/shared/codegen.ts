import type { HttpRequestDef } from './postman'
import {
  appendQueryPairs,
  buildRequestBody,
  buildUrl,
  resolveHeaders,
} from './postman'

/** Languages rendered by the request editor's "Code" tab. */
export type CodeLanguage =
  | 'javascript-fetch'
  | 'python-requests'
  | 'powershell'
  | 'go'
  | 'http'

export interface CodeLanguageOption {
  id: CodeLanguage
  label: string
  /** Suggested file extension, including the leading dot. */
  extension: string
}

export const CODE_LANGUAGES: CodeLanguageOption[] = [
  { id: 'javascript-fetch', label: 'JavaScript (fetch)', extension: '.js' },
  { id: 'python-requests', label: 'Python (requests)', extension: '.py' },
  { id: 'powershell', label: 'PowerShell', extension: '.ps1' },
  { id: 'go', label: 'Go (net/http)', extension: '.go' },
  { id: 'http', label: 'HTTP (raw)', extension: '.http' },
]

export function codeLanguageOption(language: CodeLanguage): CodeLanguageOption {
  return (
    CODE_LANGUAGES.find((entry) => entry.id === language) ?? CODE_LANGUAGES[0]
  )
}

interface PreparedForCode {
  method: string
  url: string
  headers: Array<[string, string]>
  bodyText: string | null
  formFields: Array<{ key: string; value: string }> | null
}

function prepareForCode(request: HttpRequestDef): PreparedForCode {
  let url = buildUrl(request)
  if (request.auth.mode === 'apikey' && request.auth.in === 'query') {
    url = appendQueryPairs(url, [[request.auth.key, request.auth.value]])
  }
  const body = buildRequestBody(request)
  return {
    method: (request.method || 'GET').toUpperCase(),
    url,
    headers: resolveHeaders(request),
    bodyText: body.kind === 'text' ? body.text : null,
    formFields: body.kind === 'form' ? body.fields : null,
  }
}

/** JSON string literals are also valid Python and Go quoted strings here. */
function stringLiteral(value: string): string {
  return JSON.stringify(value)
}

function powershellLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

/** Raw Go string when possible, otherwise a quoted literal. */
function goLiteral(value: string): string {
  if (!value.includes('`')) return `\`${value}\``
  return stringLiteral(value)
}

function withoutContentType(
  headers: Array<[string, string]>,
): Array<[string, string]> {
  return headers.filter(([key]) => key.toLowerCase() !== 'content-type')
}

function renderJavascript(p: PreparedForCode): string {
  const lines: string[] = [`const url = ${stringLiteral(p.url)};`, '']
  if (p.formFields) {
    lines.push('const form = new FormData();')
    for (const field of p.formFields) {
      lines.push(
        `form.append(${stringLiteral(field.key)}, ${stringLiteral(field.value)});`,
      )
    }
    lines.push('')
  }
  lines.push('const response = await fetch(url, {')
  lines.push(`  method: ${stringLiteral(p.method)},`)
  const headers = p.formFields ? withoutContentType(p.headers) : p.headers
  if (headers.length > 0) {
    lines.push('  headers: {')
    for (const [key, value] of headers) {
      lines.push(`    ${stringLiteral(key)}: ${stringLiteral(value)},`)
    }
    lines.push('  },')
  }
  if (p.formFields) {
    lines.push('  body: form,')
  } else if (p.bodyText !== null) {
    lines.push(`  body: ${stringLiteral(p.bodyText)},`)
  }
  lines.push('});')
  lines.push('')
  lines.push('const text = await response.text();')
  lines.push('console.log(response.status, text);')
  return lines.join('\n')
}

function renderPython(p: PreparedForCode): string {
  const lines: string[] = ['import requests', '', `url = ${stringLiteral(p.url)}`]
  const headers = p.formFields ? withoutContentType(p.headers) : p.headers
  if (headers.length > 0) {
    lines.push('headers = {')
    for (const [key, value] of headers) {
      lines.push(`    ${stringLiteral(key)}: ${stringLiteral(value)},`)
    }
    lines.push('}')
  }
  if (p.formFields) {
    lines.push('files = {')
    for (const field of p.formFields) {
      lines.push(
        `    ${stringLiteral(field.key)}: (None, ${stringLiteral(field.value)}),`,
      )
    }
    lines.push('}')
  }
  lines.push('')
  lines.push('response = requests.request(')
  lines.push(`    ${stringLiteral(p.method)},`)
  lines.push('    url,')
  if (headers.length > 0) lines.push('    headers=headers,')
  if (p.formFields) {
    lines.push('    files=files,')
  } else if (p.bodyText !== null) {
    lines.push(`    data=${stringLiteral(p.bodyText)},`)
  }
  lines.push(')')
  lines.push('')
  lines.push('print(response.status_code)')
  lines.push('print(response.text)')
  return lines.join('\n')
}

function renderPowershell(p: PreparedForCode): string {
  const lines: string[] = []
  const headers = p.formFields ? withoutContentType(p.headers) : p.headers
  if (headers.length > 0) {
    lines.push('$headers = @{')
    for (const [key, value] of headers) {
      lines.push(`  ${powershellLiteral(key)} = ${powershellLiteral(value)}`)
    }
    lines.push('}')
  }
  if (p.formFields) {
    lines.push('$form = @{')
    for (const field of p.formFields) {
      lines.push(
        `  ${powershellLiteral(field.key)} = ${powershellLiteral(field.value)}`,
      )
    }
    lines.push('}')
  } else if (p.bodyText !== null) {
    lines.push("$body = @'")
    lines.push(p.bodyText)
    lines.push("'@")
  }
  lines.push('')
  const args = [`-Uri ${powershellLiteral(p.url)}`, `-Method ${p.method}`]
  if (headers.length > 0) args.push('-Headers $headers')
  if (p.formFields) args.push('-Form $form')
  else if (p.bodyText !== null) args.push('-Body $body')
  lines.push(`$response = Invoke-WebRequest ${args.join(' ')}`)
  lines.push('$response.StatusCode')
  lines.push('$response.Content')
  return lines.join('\n')
}

function renderGo(p: PreparedForCode): string {
  const imports = new Set<string>(['fmt', 'io', 'net/http'])
  const bodySetup: string[] = []
  let requestBody = 'nil'

  if (p.formFields) {
    imports.add('bytes')
    imports.add('mime/multipart')
    bodySetup.push('\tvar body bytes.Buffer')
    bodySetup.push('\twriter := multipart.NewWriter(&body)')
    for (const field of p.formFields) {
      bodySetup.push(
        `\twriter.WriteField(${stringLiteral(field.key)}, ${stringLiteral(field.value)})`,
      )
    }
    bodySetup.push('\twriter.Close()')
    requestBody = '&body'
  } else if (p.bodyText !== null) {
    imports.add('strings')
    bodySetup.push(
      `\tpayload := strings.NewReader(${goLiteral(p.bodyText)})`,
    )
    requestBody = 'payload'
  }

  const lines: string[] = ['package main', '', 'import (']
  for (const name of [...imports].sort()) lines.push(`\t"${name}"`)
  lines.push(')', '', 'func main() {')
  lines.push(`\turl := ${goLiteral(p.url)}`)
  lines.push(...bodySetup)
  lines.push(
    `\treq, err := http.NewRequest(${stringLiteral(p.method)}, url, ${requestBody})`,
  )
  lines.push('\tif err != nil {')
  lines.push('\t\tpanic(err)')
  lines.push('\t}')
  if (p.formFields) {
    lines.push('\treq.Header.Set("Content-Type", writer.FormDataContentType())')
  }
  for (const [key, value] of p.headers) {
    lines.push(
      `\treq.Header.Set(${stringLiteral(key)}, ${stringLiteral(value)})`,
    )
  }
  lines.push('\tres, err := http.DefaultClient.Do(req)')
  lines.push('\tif err != nil {')
  lines.push('\t\tpanic(err)')
  lines.push('\t}')
  lines.push('\tdefer res.Body.Close()')
  lines.push('\tbody, _ := io.ReadAll(res.Body)')
  lines.push('\tfmt.Println(res.Status)')
  lines.push('\tfmt.Println(string(body))')
  lines.push('}')
  return lines.join('\n')
}

function renderRawHttp(p: PreparedForCode): string {
  let target: URL
  try {
    target = new URL(p.url)
  } catch {
    return `# Invalid URL: ${p.url}`
  }
  const path = `${target.pathname}${target.search}` || '/'
  let headers = p.headers
  let body = p.bodyText ?? ''
  if (p.formFields) {
    const boundary = '----SearchClusterUIBoundary'
    headers = [
      ...withoutContentType(p.headers),
      ['Content-Type', `multipart/form-data; boundary=${boundary}`],
    ]
    const parts = p.formFields.map(
      (field) =>
        `--${boundary}\r\nContent-Disposition: form-data; name="${field.key}"\r\n\r\n${field.value}\r\n`,
    )
    body = `${parts.join('')}--${boundary}--\r\n`
  }
  const lines = [`${p.method} ${path} HTTP/1.1`, `Host: ${target.host}`]
  for (const [key, value] of headers) lines.push(`${key}: ${value}`)
  if (body !== '') {
    lines.push(`Content-Length: ${new TextEncoder().encode(body).length}`)
    lines.push('')
    lines.push(body)
  } else {
    lines.push('')
  }
  return lines.join('\n')
}

/** Render the request as a code snippet in the requested language. */
export function generateCode(
  request: HttpRequestDef,
  language: CodeLanguage,
): string {
  const prepared = prepareForCode(request)
  switch (language) {
    case 'javascript-fetch':
      return renderJavascript(prepared)
    case 'python-requests':
      return renderPython(prepared)
    case 'powershell':
      return renderPowershell(prepared)
    case 'go':
      return renderGo(prepared)
    case 'http':
      return renderRawHttp(prepared)
  }
}
