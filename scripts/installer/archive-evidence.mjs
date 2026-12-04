// Migration prefixes often share their seed-row fingerprints. Preserve every
// prefix while storing identical fingerprints once in the Worker bundle.
export function bundleArchiveEvidence(evidence) {
 const rowIndexes = new Map();
 const rows = [];
 const compact = prefixes => prefixes?.map(({seeds,...prefix}) => ({...prefix,seeds:seeds.map(row => {
  const key = JSON.stringify(row);
  if (!rowIndexes.has(key)) {
   rowIndexes.set(key,rows.length);
   rows.push(row);
  }
  return rowIndexes.get(key);
 })}));
 const {prefixes,nativePrefixes,...rest} = evidence;
 const bundle = {...rest,prefixes:compact(prefixes),nativePrefixes:compact(nativePrefixes)};
 return `const rows = ${JSON.stringify(rows)};
const bundle = ${JSON.stringify(bundle)};
for (const prefixes of [bundle.prefixes,bundle.nativePrefixes]) {
 if (prefixes) for (const prefix of prefixes) prefix.seeds = prefix.seeds.map(index => rows[index]);
}
export default bundle;`;
}

export function compactArchiveEvidence() {
 return {
  name:'coffer:compact-archive-evidence',
  transform(source,id) {
   const start = 'export default ';
   if (id !== '\0virtual:rer-legacy-migration-evidence' || !source.startsWith(start + '{')) return;
   return bundleArchiveEvidence(JSON.parse(source.slice(start.length,-1)));
  },
 };
}
