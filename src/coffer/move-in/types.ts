import type { SourceDefinition } from './source-definitions'
import type { FieldMapping } from './custom-review-types'
/** Normalized, source-referenced preview. No database writes or invented CRM IDs. */
import type { importSourceNames } from './sources'
export type ImportSource = keyof typeof importSourceNames
export type SpreadsheetMapping = { name: string; recordType: 'gift'|'donor'|'note'; columns: {column:string;field:string;sheet?:string}[]; translations?: {fund?:Record<string,string>;method?:Record<string,string>}; donorMatches?: Record<string,{id:string;version:number}> }
export type ExportFile = { name: string; base64: string }
export type SourceLocation = { file: string; sheet: string; row: number }
export type Diagnostic = Partial<SourceLocation> & { severity: 'error' | 'warning'; code: string; message: string; column?: string }
export type UnmappedValue = SourceLocation & { column: string; value: string; reason: string }
export type CustomImportKind = 'constituent' | 'gift' | 'pledge' | 'interaction' | 'note'
export type CustomImportMapping = { source: ImportSource; column: string; sourceDefinitionId?:string; sheet?: string; key: string; label: string; kind: CustomImportKind; type: 'text'|'number'|'currency'|'date'|'year'|'checkbox'; entry: 'free-form'|'pick-one'|'pick-many'; choices: string[]; version?: number }
export type ImportedCustomValue = { mapping: CustomImportMapping; sourceMetadata?: Record<string,unknown>[]; value: string; original: string; location: SourceLocation }
export type Located = { location: SourceLocation; customValues?: ImportedCustomValue[] }
export type ParsedContact={active?:boolean;source?:string;sourceOn?:string;externalId:string;kind:'email'|'phone'|'address';type:string;value:string;primary:boolean;startsOn:string|null;endsOn:string|null}
export type ParsedDonor = Located & {
 expectedNativeId?:string; match?:{id:string;version:number}; contacts?:ParsedContact[]; externalId: string; name: string; email: string; phone: string; addressLine1: string; addressLine2: string
 city: string; region: string; postalCode: string; country: string; householdKey: string; householdName: string
 firstName: string; lastName: string; prefix?: string; middleName?: string; suffix?: string; nickname?: string; constituentStatus?: string; deceasedOn?: string; statusReason?: string; informalName?: string; formalName?: string; envelopeName?: string; recognitionName?: string; organization: boolean
}
export type ParsedGift = Located & {
 designations?:{externalId:string;fund:string;amountCents:number;campaign:string;appeal:string}[]; platform?: {feeCents:number;campaignId:string;campaignName:string}; externalId: string; donorExternalId: string; receivedOn: string; amountCents: number; fund: string
 campaign: string; appeal?: string; channel?: string; checkReference?: string; method: string; note: string; pledgeExternalId: string; installmentExternalId?: string; noGoodsOrServices: boolean; goodsCents: number | null; goodsDescription: string; tribute?: ParsedTribute; acknowledgment?: ParsedAcknowledgment
}
export type ParsedTribute = { kind: 'honor' | 'memory'; honoree: string; notifiedName?: string; notifiedEmail?: string; notifiedAddress?: string; sourceGroup?: string }
export type ParsedAcknowledgment = {
 status: 'acknowledged' | 'not acknowledged' | 'do not acknowledge'
 acknowledgedOn: string | null; method: string | null; reason: string | null; sourceReference: string | null; interactionExternalId?: string | null
}
export type ParsedHousehold = Located & { externalId: string; name: string; headExternalId?: string; addressee?: string; formal?: string; informal?: string }
export type ParsedRelationship = Located & { externalId: string; donorExternalId: string; relatedDonorExternalId: string; type: string }
export type ParsedSoftCredit = Located & { externalId: string; donorExternalId: string; giftExternalId: string; amountCents: number; pledgeExternalId: string; acknowledgment?: ParsedAcknowledgment }
export type ParsedPledge = Located & { externalId: string; donorExternalId: string; pledgedOn: string; amountCents: number; fund: string; note: string }
export type ParsedInstallment = Located & { externalId: string; pledgeExternalId: string; dueOn: string; amountCents: number }
export type ParsedNote = Located & { sourceObject?:'action'|'activity'|'note'; externalId: string; donorExternalId: string; text: string; date: string; type: string }
export type Total = { giftCount: number; amountCents: number }
export type ImportTotals = Total & { byYear: Record<string, Total>; byFund: Record<string, Total>; byDonor: Record<string, Total>; complete: boolean }
export type ControlTotal = Located & {
 scope: 'all' | 'year' | 'fund' | 'donor'; key: string; giftCount: number | null; amountCents: number | null
 actual: Total; matches: boolean
}
export type ConsentChannel = 'email'|'mail'|'phone'|'sms'
export type SolicitCodeRule = { type: 'stop' | 'channels' | 'limit' | 'ignore' | 'withdraw' | 'tag'; channels?: ConsentChannel[]; maxAsks?: number }
export type ParsedSolicitation = Located & { externalId:string; donorExternalId:string; type:'stop'|'channels'|'limit'; channels:string[]; maxAsks:number|null; sourceOn:string; codes:string[] }
export type ParsedWithdrawal = Located & { externalId:string; donorExternalId:string; channel:ConsentChannel; sourceOn:string; codes:string[]; status?:'granted'|'withdrawn'|'unknown' }
export type ParsedCommunicationTag = Located & { externalId:string; donorExternalId:string; code:string }
export type ParsedRecurringReference = Located & {fund?:string;appeal?:string;schedule?:{startsOn:string;endsOn:string|null};externalId:string;donorExternalId:string;amountCents:number;frequency:string;status:string;method:string;campaign:string;nextOn:string|null;customerReference:string|null;paymentMethodReference:string|null}
export type ParsedOpportunity = Located & {closedOn?:string;giftExternalId?:string;pledgeExternalId?:string;sourceInactive?:boolean;sourceFundraisers?:string[];externalId:string;donorExternalId:string;label:string;stage:string;stageVersion?:number;stageLabel?:string;ownerName?:string;sourceStage:string;ownerId:string;ownerVersion:number;askAmountCents:number;expectedAmountCents:number;probability:number;fund:string;sourceCampaign:string;expectedCloseOn:string;nextStep:string}
export type ParsedTask = Located & {externalId:string;donorExternalId:string;ownerId:string;ownerVersion:number;ownerName?:string;title:string;dueOn:string;kind:'call'|'meeting'|'follow_up';prospectExternalId?:string;sourceCategory:string}
export type SourceCoverage = { provider?:string; currency?:string; counts:Record<string,number>; unsupported:string[] }
export type ParsedImport = { tasks?:ParsedTask[];definitionMappings?:CustomImportMapping[]; opportunities?:ParsedOpportunity[]; sourceCoverage?:SourceCoverage;
 columnDefinitions?:SourceDefinition[];columnMappings?:FieldMapping[];
 recurringReferences?:ParsedRecurringReference[]; communicationTags?:ParsedCommunicationTag[]; unmappedSolicitCodes?:string[];
 spreadsheet?:SpreadsheetMapping; customFields?: CustomImportMapping[]; sourceColumns?: {column:string;sheet:string;kind:string}[]; source: ImportSource; solicitations?: ParsedSolicitation[]; channelWithdrawals?: ParsedWithdrawal[]; solicitCodes?: Record<string,SolicitCodeRule>; donors: ParsedDonor[]; gifts: ParsedGift[]; households: ParsedHousehold[]
 relationships: ParsedRelationship[]; softCredits: ParsedSoftCredit[]; pledges: ParsedPledge[]
 installments: ParsedInstallment[]; notes: ParsedNote[]; unmapped: UnmappedValue[]; diagnostics: Diagnostic[]
 sourceTotals: ImportTotals; mappedTotals: ImportTotals; controlTotals: ControlTotal[]
 files: { name: string; bytes: number; sheets: string[]; rows: number }[]
}
export type ParseInput = { blackbaud?:{accessToken:string;subscriptionKey:string}; deferCustomValues?:boolean; neonExportCurrency?:string; neon?:{organizationId:string;apiKey:string;currency?:string}; givebutterKey?:string; givebutterAmountUnit?:'cents'|'dollars'; matchedDonors?:Record<string,{id:string;name:string}>; spreadsheet?:SpreadsheetMapping; customFields?: CustomImportMapping[] | string; source: ImportSource; files: ExportFile[]; noGoodsOrServices?: boolean; solicitCodes?: Record<string,SolicitCodeRule> }
export type Cell = string | number | boolean | Date | null
export type Table = { file: string; sheet: string; rows: Cell[][] }

/** Explicitly reviewed file evidence; none of these references grant billing authority. */
export type VaultMappingInput = {
 source: ImportSource; sourceAccount: string; destinationAccount: string;
 plans: ExportFile; mappings: ExportFile[];
 donors: Record<string,{id:string;version:number}>;
}
export type VaultPlan = {
 source_plan_id:string; source_donor_id:string; source_customer_id:string; source_payment_id:string;
 payment_type:string; amount_cents:number; currency:string; frequency:string; fund:string; campaign:string;
 next_charge_on:string; history_reference:string; authorization_reference:string; authorization_date:string; authorization_method:string;
}
export type VaultRow = {
 donorId:string; donorVersion:number; sourceIdentityHash:string; plan:VaultPlan;
 mapping:null|{old_customer_id:string;new_customer_id:string;old_source_id:string;new_source_id:string};
 category:'matched'|'missing'|'conflicting'|'unsupported'; reason:string;
}
