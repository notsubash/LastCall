/** Max aliases per GraphQL document (spec §9). */
const MAX_ALIASES = 30;

export const ACCOUNT = 'query Account { account { id email organizations { id name } } }';

/** One query listing channels for every organization, aliased o0…oN. Variables are `{ o0: orgIds[0], … }`. */
export function channelsDocument(orgIds: string[]): string {
  if (orgIds.length > MAX_ALIASES) {
    throw new Error(`channelsDocument: ${orgIds.length} organizations exceeds ${MAX_ALIASES} aliases`);
  }
  const aliases = orgIds.map((_, i) => `o${i}`);
  const params = aliases.map((a) => `$${a}: OrganizationId!`).join(', ');
  const fields = aliases
    .map((a) => `  ${a}: channels(input: {organizationId: $${a}}) { id name service isDisconnected }`)
    .join('\n');
  return `query Channels(${params}) {\n${fields}\n}`;
}
