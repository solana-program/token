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
    TOKEN_PROGRAM_ADDRESS,
    fetchToken,
    findAssociatedTokenPda,
    getMintToInstruction,
    getRecoverNestedAssociatedTokenInstruction,
    getRecoverNestedAssociatedTokenInstructionAsync,
    parseAssociatedTokenInstruction,
    parseRecoverNestedAssociatedTokenInstruction,
} from '../src';
import { createTestClient } from './_setup';

const TOKEN_2022_PROGRAM_ADDRESS = address('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');

it.each([
    { name: 'single-owner accounts' },
    { name: 'an empty signer list', multisig: false },
    { name: 'mixed token programs (SPL owner, Token-2022 nested)', nestedTokenProgram: TOKEN_2022_PROGRAM_ADDRESS },
    {
        name: 'mixed token programs (Token-2022 owner, SPL nested)',
        tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
        nestedTokenProgram: TOKEN_PROGRAM_ADDRESS,
    },
    {
        name: 'a multisig with an explicit nested program',
        multisig: true,
        nestedTokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
    },
    { name: 'a multisig with the default nested program', multisig: true },
    {
        name: 'a multisig with the owner program as the default nested program',
        multisig: true,
        tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
    },
])('builds and parses RecoverNested with $name', async ({ multisig, nestedTokenProgram, tokenProgram }) => {
    const [wallet, ownerMint, nestedMint, firstSigner, secondSigner] = await Promise.all([
        generateKeyPairSigner(),
        generateKeyPairSigner(),
        generateKeyPairSigner(),
        generateKeyPairSigner(),
        generateKeyPairSigner(),
    ]);
    const multiSigners = multisig ? [firstSigner, secondSigner] : multisig === false ? [] : undefined;
    const ownerProgram = tokenProgram ?? TOKEN_PROGRAM_ADDRESS;
    const nestedProgram = nestedTokenProgram ?? ownerProgram;
    const ownerAta = await findAssociatedTokenPda({
        owner: wallet.address,
        tokenProgram: ownerProgram,
        mint: ownerMint.address,
    });
    const [nestedAta, destinationAta] = await Promise.all([
        findAssociatedTokenPda({ owner: ownerAta[0], tokenProgram: nestedProgram, mint: nestedMint.address }),
        findAssociatedTokenPda({ owner: wallet.address, tokenProgram: nestedProgram, mint: nestedMint.address }),
    ]);
    const input = {
        walletAddress: multisig ? wallet.address : wallet,
        ownerTokenMintAddress: ownerMint.address,
        nestedTokenMintAddress: nestedMint.address,
        tokenProgram,
        nestedTokenProgram,
        multiSigners,
    };
    const instruction = await getRecoverNestedAssociatedTokenInstructionAsync(input);
    const syncInstruction = getRecoverNestedAssociatedTokenInstruction({
        ...input,
        ownerAssociatedAccountAddress: ownerAta,
        nestedAssociatedAccountAddress: nestedAta,
        destinationAssociatedAccountAddress: destinationAta,
    });
    expect(instruction).toEqual(syncInstruction);

    const baseAccounts = {
        nestedAssociatedAccountAddress: { address: nestedAta[0], role: AccountRole.WRITABLE },
        nestedTokenMintAddress: { address: nestedMint.address, role: AccountRole.READONLY },
        destinationAssociatedAccountAddress: { address: destinationAta[0], role: AccountRole.WRITABLE },
        ownerAssociatedAccountAddress: { address: ownerAta[0], role: AccountRole.READONLY },
        ownerTokenMintAddress: { address: ownerMint.address, role: AccountRole.READONLY },
        walletAddress: multisig
            ? { address: wallet.address, role: AccountRole.WRITABLE }
            : { address: wallet.address, role: AccountRole.WRITABLE_SIGNER, signer: wallet },
        tokenProgram: { address: ownerProgram, role: AccountRole.READONLY },
    };
    const nestedProgramMeta =
        multisig || nestedTokenProgram ? { address: nestedProgram, role: AccountRole.READONLY } : undefined;
    const signerMetas = (multiSigners ?? []).map(signer => ({
        address: signer.address,
        role: AccountRole.READONLY_SIGNER,
        signer,
    }));
    expect(instruction.programAddress).toBe(ASSOCIATED_TOKEN_PROGRAM_ADDRESS);
    expect(instruction.data).toEqual(Uint8Array.of(2));
    expect(instruction.accounts).toEqual([
        ...Object.values(baseAccounts),
        ...(nestedProgramMeta ? [nestedProgramMeta] : []),
        ...signerMetas,
    ]);
    expect(instruction.accounts.slice(8)).toEqual(signerMetas);

    const parsed = parseRecoverNestedAssociatedTokenInstruction(instruction);
    expect(parsed).toEqual({
        programAddress: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
        accounts: { ...baseAccounts, nestedTokenProgram: nestedProgramMeta },
        data: { discriminator: 2 },
    });
    expect(parseAssociatedTokenInstruction(instruction)).toEqual({
        instructionType: AssociatedTokenInstruction.RecoverNestedAssociatedToken,
        ...parsed,
    });
});

it('preserves AccountSignerMeta on single-owner walletAddress and explicit signer roles', async () => {
    const [wallet, ownerMint, nestedMint, signer] = await Promise.all([
        generateKeyPairSigner(),
        generateKeyPairSigner(),
        generateKeyPairSigner(),
        generateKeyPairSigner(),
    ]);

    const singleOwnerIx = await getRecoverNestedAssociatedTokenInstructionAsync({
        walletAddress: wallet,
        ownerTokenMintAddress: ownerMint.address,
        nestedTokenMintAddress: nestedMint.address,
    });
    expect(singleOwnerIx.accounts[5].signer).toBe(wallet);

    const explicitWritableSignerMeta = {
        address: signer.address,
        role: AccountRole.WRITABLE_SIGNER,
        signer,
    } as const;
    const multisigIx = await getRecoverNestedAssociatedTokenInstructionAsync({
        walletAddress: wallet.address,
        ownerTokenMintAddress: ownerMint.address,
        nestedTokenMintAddress: nestedMint.address,
        multiSigners: [explicitWritableSignerMeta],
    });
    expect(multisigIx.accounts[8]).toEqual(explicitWritableSignerMeta);
});

it('rejects RecoverNested instructions with fewer than 7 accounts', async () => {
    const [wallet, ownerMint, nestedMint] = await Promise.all([
        generateKeyPairSigner(),
        generateKeyPairSigner(),
        generateKeyPairSigner(),
    ]);
    const instruction = await getRecoverNestedAssociatedTokenInstructionAsync({
        walletAddress: wallet,
        ownerTokenMintAddress: ownerMint.address,
        nestedTokenMintAddress: nestedMint.address,
    });

    try {
        parseRecoverNestedAssociatedTokenInstruction({
            ...instruction,
            accounts: instruction.accounts.slice(0, 6),
        });
        expect.unreachable('expected insufficient accounts error');
    } catch (error) {
        expect(isSolanaError(error, SOLANA_ERROR__PROGRAM_CLIENTS__INSUFFICIENT_ACCOUNT_METAS)).toBe(true);
    }
});

it('recovers a nested ATA on LiteSVM', async () => {
    const client = await createTestClient();
    const [wallet, ownerMint, nestedMint] = await Promise.all([
        generateKeyPairSigner(),
        generateKeyPairSigner(),
        generateKeyPairSigner(),
    ]);

    await client.token.instructions
        .createMint({ newMint: ownerMint, decimals: 0, mintAuthority: client.payer.address })
        .sendTransaction();
    await client.token.instructions
        .createMint({ newMint: nestedMint, decimals: 2, mintAuthority: client.payer.address })
        .sendTransaction();

    const ownerAta = await client.associatedToken.instructions.createAssociatedToken({
        owner: wallet.address,
        mint: ownerMint.address,
    });
    const nestedAta = await client.associatedToken.instructions.createAssociatedToken({
        owner: ownerAta.accounts[1].address,
        mint: nestedMint.address,
    });
    const destinationAta = await client.associatedToken.instructions.createAssociatedToken({
        owner: wallet.address,
        mint: nestedMint.address,
    });
    const nested = nestedAta.accounts[1].address;
    const destination = destinationAta.accounts[1].address;
    await client.sendTransaction([
        ownerAta,
        nestedAta,
        destinationAta,
        getMintToInstruction({ mint: nestedMint.address, token: nested, mintAuthority: client.payer, amount: 42n }),
    ]);
    const walletBalance = client.svm.getBalance(wallet.address) ?? 0n;
    const nestedAccount = await fetchToken(client.rpc, nested);

    await client.associatedToken.instructions
        .recoverNestedAssociatedToken({
            walletAddress: wallet,
            nestedTokenMintAddress: nestedMint.address,
            ownerTokenMintAddress: ownerMint.address,
        })
        .sendTransaction();

    expect((await fetchToken(client.rpc, destination)).data.amount).toBe(42n);
    expect(client.svm.getAccount(nested).exists).toBe(false);
    expect(client.svm.getBalance(wallet.address)).toBe(walletBalance + nestedAccount.lamports);
});
