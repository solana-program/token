import { SYSTEM_PROGRAM_ADDRESS } from '@solana-program/system';
import {
    AccountRole,
    SOLANA_ERROR__PROGRAM_CLIENTS__INSUFFICIENT_ACCOUNT_METAS,
    address,
    generateKeyPairSigner,
    isSolanaError,
} from '@solana/kit';
import { expect, it } from 'vitest';

import {
    ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
    AssociatedTokenInstruction,
    CreateMode,
    TOKEN_PROGRAM_ADDRESS,
    findAssociatedTokenPda,
    getCreateAssociatedTokenWithArgsInstruction,
    getCreateAssociatedTokenWithArgsInstructionAsync,
    getCreateAssociatedTokenWithArgsInstructionDataDecoder,
    identifyAssociatedTokenInstruction,
    parseAssociatedTokenInstruction,
    parseCreateAssociatedTokenWithArgsInstruction,
} from '../src';
import { createTestClient } from './_setup';

const SYSVAR_RENT_ADDRESS = address('SysvarRent111111111111111111111111111111111');
const TOKEN_2022_PROGRAM_ADDRESS = address('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');

it('auto-derives ata, canonical bump, and default rent sysvar', async () => {
    const [payer, owner, mint] = await Promise.all([
        generateKeyPairSigner(),
        generateKeyPairSigner(),
        generateKeyPairSigner(),
    ]);
    const ata = await findAssociatedTokenPda({
        owner: owner.address,
        mint: mint.address,
        tokenProgram: TOKEN_PROGRAM_ADDRESS,
    });
    const input = { payer, owner: owner.address, mint: mint.address, mode: CreateMode.Always };

    const syncInstruction = getCreateAssociatedTokenWithArgsInstruction({ ...input, ata });
    const asyncInstruction = await getCreateAssociatedTokenWithArgsInstructionAsync(input);
    expect(asyncInstruction).toEqual(syncInstruction);
    expect(asyncInstruction.programAddress).toBe(ASSOCIATED_TOKEN_PROGRAM_ADDRESS);
    expect(asyncInstruction.data).toEqual(Uint8Array.from([3, 0, ata[1], 0, 0, 0, 0]));
    expect(asyncInstruction.accounts).toEqual([
        { address: payer.address, role: AccountRole.WRITABLE_SIGNER, signer: payer },
        { address: ata[0], role: AccountRole.WRITABLE },
        { address: owner.address, role: AccountRole.READONLY },
        { address: mint.address, role: AccountRole.READONLY },
        { address: SYSTEM_PROGRAM_ADDRESS, role: AccountRole.READONLY },
        { address: TOKEN_PROGRAM_ADDRESS, role: AccountRole.READONLY },
        { address: SYSVAR_RENT_ADDRESS, role: AccountRole.READONLY },
    ]);
    expect(identifyAssociatedTokenInstruction(asyncInstruction)).toBe(
        AssociatedTokenInstruction.CreateAssociatedTokenWithArgs,
    );

    const parsed = parseCreateAssociatedTokenWithArgsInstruction(asyncInstruction);
    expect(parsed).toEqual({
        programAddress: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
        accounts: {
            payer: { address: payer.address, role: AccountRole.WRITABLE_SIGNER, signer: payer },
            ata: { address: ata[0], role: AccountRole.WRITABLE },
            owner: { address: owner.address, role: AccountRole.READONLY },
            mint: { address: mint.address, role: AccountRole.READONLY },
            systemProgram: { address: SYSTEM_PROGRAM_ADDRESS, role: AccountRole.READONLY },
            tokenProgram: { address: TOKEN_PROGRAM_ADDRESS, role: AccountRole.READONLY },
            rentSysvar: { address: SYSVAR_RENT_ADDRESS, role: AccountRole.READONLY },
        },
        data: { discriminator: 3, mode: CreateMode.Always, bump: ata[1], accountLen: 0 },
    });
    expect(parseAssociatedTokenInstruction(asyncInstruction)).toEqual({
        instructionType: AssociatedTokenInstruction.CreateAssociatedTokenWithArgs,
        ...parsed,
    });
});

it.each([
    {
        name: 'explicit bump 0 override',
        args: { mode: CreateMode.Always, bump: 0 },
        bytes: [3, 0, 0, 0, 0, 0, 0],
        hints: { bump: 0, accountLen: 0 },
    },
    {
        name: 'custom bump and accountLen with Token-2022',
        args: {
            mode: CreateMode.Idempotent,
            bump: 253,
            accountLen: 0x04030201,
            tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
        },
        bytes: [3, 1, 253, 1, 2, 3, 4],
        hints: { bump: 253, accountLen: 0x04030201 },
    },
    {
        name: 'only the bump hint',
        args: { mode: CreateMode.Idempotent, bump: 254 },
        bytes: [3, 1, 254, 0, 0, 0, 0],
        hints: { bump: 254, accountLen: 0 },
    },
    {
        name: 'max u32 accountLen with explicit bump 0',
        args: { mode: CreateMode.Always, bump: 0, accountLen: 0xffffffff },
        bytes: [3, 0, 0, 255, 255, 255, 255],
        hints: { bump: 0, accountLen: 0xffffffff },
    },
])('builds and parses CreateWithArgs with $name', async ({ args, bytes, hints }) => {
    const [payer, owner, mint] = await Promise.all([
        generateKeyPairSigner(),
        generateKeyPairSigner(),
        generateKeyPairSigner(),
    ]);
    const input = { payer, owner: owner.address, mint: mint.address, ...args };
    const tokenProgram = args.tokenProgram ?? TOKEN_PROGRAM_ADDRESS;
    const ata = await findAssociatedTokenPda({ owner: owner.address, mint: mint.address, tokenProgram });

    const syncInstruction = getCreateAssociatedTokenWithArgsInstruction({ ...input, ata });
    const asyncInstruction = await getCreateAssociatedTokenWithArgsInstructionAsync(input);
    expect(asyncInstruction).toEqual(syncInstruction);
    expect(asyncInstruction.data).toEqual(Uint8Array.from(bytes));

    const parsed = parseCreateAssociatedTokenWithArgsInstruction(asyncInstruction);
    expect(parsed.data).toEqual({ discriminator: 3, mode: args.mode, ...hints });
});

it('falls back to bump 0 when ata is passed as a plain address', async () => {
    const [payer, owner, mint] = await Promise.all([
        generateKeyPairSigner(),
        generateKeyPairSigner(),
        generateKeyPairSigner(),
    ]);
    const [ataAddress] = await findAssociatedTokenPda({
        owner: owner.address,
        mint: mint.address,
        tokenProgram: TOKEN_PROGRAM_ADDRESS,
    });
    const input = {
        payer,
        ata: ataAddress,
        owner: owner.address,
        mint: mint.address,
        mode: CreateMode.Idempotent,
        accountLen: 170,
    };

    const syncInstruction = getCreateAssociatedTokenWithArgsInstruction(input);
    const asyncInstruction = await getCreateAssociatedTokenWithArgsInstructionAsync(input);
    expect(asyncInstruction).toEqual(syncInstruction);
    expect(asyncInstruction.data).toEqual(Uint8Array.from([3, 1, 0, 170, 0, 0, 0]));
});

it('parses a 6-account CreateWithArgs instruction without rentSysvar', async () => {
    const [payer, owner, mint] = await Promise.all([
        generateKeyPairSigner(),
        generateKeyPairSigner(),
        generateKeyPairSigner(),
    ]);
    const instruction = await getCreateAssociatedTokenWithArgsInstructionAsync({
        payer,
        owner: owner.address,
        mint: mint.address,
        mode: CreateMode.Idempotent,
    });
    const withoutRent = {
        ...instruction,
        accounts: instruction.accounts.slice(0, 6),
    };

    const parsed = parseCreateAssociatedTokenWithArgsInstruction(withoutRent);
    expect(parsed.accounts.rentSysvar).toBeUndefined();
    expect(parsed.data.mode).toBe(CreateMode.Idempotent);
});

it('rejects CreateWithArgs instructions with fewer than 6 accounts or invalid mode', async () => {
    const [payer, owner, mint] = await Promise.all([
        generateKeyPairSigner(),
        generateKeyPairSigner(),
        generateKeyPairSigner(),
    ]);
    const instruction = await getCreateAssociatedTokenWithArgsInstructionAsync({
        payer,
        owner: owner.address,
        mint: mint.address,
        mode: CreateMode.Always,
    });

    try {
        parseCreateAssociatedTokenWithArgsInstruction({
            ...instruction,
            accounts: instruction.accounts.slice(0, 5),
        });
        expect.unreachable('expected insufficient accounts error');
    } catch (error) {
        expect(isSolanaError(error, SOLANA_ERROR__PROGRAM_CLIENTS__INSUFFICIENT_ACCOUNT_METAS)).toBe(true);
    }

    expect(() =>
        getCreateAssociatedTokenWithArgsInstructionDataDecoder().decode(Uint8Array.from([3, 2, 0, 0, 0, 0, 0])),
    ).toThrow();
});

it('builds CreateWithArgs via the associatedTokenProgram plugin', async () => {
    const client = await createTestClient();
    const [owner, mint] = await Promise.all([generateKeyPairSigner(), generateKeyPairSigner()]);
    const [ata, bump] = await findAssociatedTokenPda({
        owner: owner.address,
        mint: mint.address,
        tokenProgram: TOKEN_PROGRAM_ADDRESS,
    });

    const instruction = await client.associatedToken.instructions.createAssociatedTokenWithArgs({
        owner: owner.address,
        mint: mint.address,
        mode: CreateMode.Idempotent,
    });

    expect(instruction.accounts[0].address).toBe(client.payer.address);
    expect(instruction.accounts[1].address).toBe(ata);
    expect(instruction.data).toEqual(Uint8Array.from([3, 1, bump, 0, 0, 0, 0]));
});
