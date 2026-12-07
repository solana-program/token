import { AccountMeta, Address, Instruction, InstructionWithData, ReadonlyUint8Array } from '@solana/kit';

import {
    BATCH_DISCRIMINATOR,
    BatchInstruction as GeneratedBatchInstruction,
    getBatchInstruction as generatedGetBatchInstruction,
    parseBatchInstruction as generatedParseBatchInstruction,
    ParsedBatchInstruction,
    ParsedTokenInstruction,
    parseTokenInstruction,
    TOKEN_PROGRAM_ADDRESS,
} from './generated';

declare const nonBatchable: '__non_batchable:@solana-program/token';

type BatchableInstruction<TProgramAddress extends string = string> = Instruction<TProgramAddress> & {
    readonly [nonBatchable]?: never;
};

export type BatchInstruction<
    TProgram extends string = typeof TOKEN_PROGRAM_ADDRESS,
    TRemainingAccounts extends readonly AccountMeta<string>[] = [],
> = GeneratedBatchInstruction<TProgram, TRemainingAccounts> & { readonly [nonBatchable]: true };

export function getBatchInstruction<TProgramAddress extends Address = typeof TOKEN_PROGRAM_ADDRESS>(
    instructions: BatchableInstruction<TProgramAddress>[],
    config?: { programAddress?: TProgramAddress | { readonly address: TProgramAddress } },
): BatchInstruction<TProgramAddress, AccountMeta<string>[]> {
    const programAddressInput = config?.programAddress ?? TOKEN_PROGRAM_ADDRESS;
    const programAddress = typeof programAddressInput === 'string' ? programAddressInput : programAddressInput.address;
    const hasNestedBatchInstruction = instructions.some(
        instruction => instruction.programAddress === programAddress && instruction.data?.[0] === BATCH_DISCRIMINATOR,
    );
    if (hasNestedBatchInstruction) {
        throw new Error('Batch instructions cannot be nested within other batch instructions.');
    }

    const accounts = instructions.flatMap(instruction => instruction.accounts ?? []);
    const data = instructions.map(instruction => ({
        numberOfAccounts: instruction.accounts?.length ?? 0,
        instructionData: instruction.data ?? new Uint8Array(),
    }));

    return Object.freeze({
        ...generatedGetBatchInstruction<TProgramAddress>({ data }, config),
        accounts,
    }) as BatchInstruction<TProgramAddress, AccountMeta<string>[]>;
}

export function parseBatchInstruction<TProgram extends string>(
    instruction: Instruction<TProgram> & InstructionWithData<ReadonlyUint8Array>,
): ParsedBatchInstruction<TProgram> & { instructions: ParsedTokenInstruction<TProgram>[] } {
    const rawBatchInstruction = generatedParseBatchInstruction(instruction);
    let accountOffset = 0;
    const instructions = rawBatchInstruction.data.data.map(({ numberOfAccounts, instructionData }) => {
        const innerInstruction = parseTokenInstruction<TProgram>({
            programAddress: instruction.programAddress,
            data: instructionData,
            accounts: instruction.accounts?.slice(accountOffset, accountOffset + numberOfAccounts) ?? [],
        });
        accountOffset += numberOfAccounts;
        return innerInstruction;
    });

    return { ...rawBatchInstruction, instructions };
}

/** Instruction-level sizes only; these do not include transaction overhead or account deduplication. */
export function getBatchInstructionSizing<TProgramAddress extends Address = typeof TOKEN_PROGRAM_ADDRESS>(
    instructions: BatchableInstruction<TProgramAddress>[],
    config?: { programAddress?: TProgramAddress | { readonly address: TProgramAddress } },
) {
    if (instructions.length === 0) {
        return { entries: [], totalDataBytes: 0, totalAccountMetas: 0, empty: true };
    }
    const batch = getBatchInstruction(instructions, config);
    return {
        entries: instructions.map(instruction => ({
            dataBytes: instruction.data?.length ?? 0,
            accountMetas: instruction.accounts?.length ?? 0,
        })),
        totalDataBytes: batch.data?.length ?? 0,
        totalAccountMetas: batch.accounts?.length ?? 0,
        empty: false,
    };
}
