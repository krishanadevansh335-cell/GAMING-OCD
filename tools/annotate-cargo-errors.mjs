// Print Cargo diagnostics and expose errors in GitHub check annotations.
import { createInterface } from 'node:readline';

const escape = value => String(value).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
const tail = [];
let errors = 0;
for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  let event;
  try { event = JSON.parse(line); } catch {
    console.log(line);
    tail.push(line);
    if (tail.length > 40) tail.shift();
    continue;
  }
  if (event.reason !== 'compiler-message') continue;
  const diagnostic = event.message;
  const rendered = diagnostic.rendered ?? diagnostic.message ?? '';
  process.stdout.write(rendered.endsWith('\n') ? rendered : rendered + '\n');
  if (diagnostic.level !== 'error' || ++errors > 10) continue;
  const span = diagnostic.spans?.find(item => item.is_primary);
  const filename = span?.file_name.replaceAll('%', '%25').replaceAll(',', '%2C').replaceAll(':', '%3A');
  const location = span ? ` file=${filename},line=${span.line_start}` : '';
  console.log(`::error${location}::${escape(rendered.slice(0, 8000))}`);
}
if (!errors && tail.some(line => /error/i.test(line))) {
  console.log(`::error::${escape(tail.join('\n').slice(-8000))}`);
}
