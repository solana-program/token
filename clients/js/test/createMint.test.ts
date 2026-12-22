import { SYSTEM_PROGRAM_ADDRESS } from '@solana-program/system';
import { Account, createAddressWithSeed, generateKeyPairSigner, isSignerRole, lamports, none, some } from '@solana/kit';
import { expect, it } from 'vitest';

import { fetchMint, Mint, TOKEN_PROGRAM_ADDRESS } from '../src';
import { createTestClient, TOKEN_2022_PROGRAM_ADDRESS } from './_setup';

it('creates and initializes a new mint account', async () => {
    // Given an authority and a mint account.
    const client = await createTestClient();
    const [authority, mint] = await Promise.all([generateKeyPairSigner(), generateKeyPairSigner()]);

    // When we create and initialize a mint account at this address.
    await client.token.instructions
        .createMint({ newMint: mint, decimals: 2, mintAuthority: authority.address })
        .sendTransaction();

    // Then we expect the mint account to exist and have the following data.
    const mintAccount = await fetchMint(client.rpc, mint.address);
    expect(mintAccount).toMatchObject(<Account<Mint>>{
        address: mint.address,
        data: {
            mintAuthority: some(authority.address),
            supply: 0n,
            decimals: 2,
            isInitialized: true,
            freezeAuthority: none(),
        },
    });
});

it('creates a new mint account with a freeze authority', async () => {
    // Given an authority and a mint account.
    const client = await createTestClient();
    const [mintAuthority, freezeAuthority, mint] = await Promise.all([
        generateKeyPairSigner(),
        generateKeyPairSigner(),
        generateKeyPairSigner(),
    ]);

    // When we create and initialize a mint account at this address.
    await client.token.instructions
        .createMint({
            newMint: mint,
            decimals: 2,
            mintAuthority: mintAuthority.address,
            freezeAuthority: freezeAuthority.address,
        })
        .sendTransaction();

    // Then we expect the mint account to exist and have the following data.
    const mintAccount = await fetchMint(client.rpc, mint.address);
    expect(mintAccount).toMatchObject(<Account<Mint>>{
        address: mint.address,
        data: {
            mintAuthority: some(mintAuthority.address),
            freezeAuthority: some(freezeAuthority.address),
        },
    });
});

it('accepts address wrappers for the program overrides', async () => {
    // Given an authority and a mint account.
    const client = await createTestClient();
    const [authority, mint] = await Promise.all([generateKeyPairSigner(), generateKeyPairSigner()]);

    // When we create the mint passing the programs as HasAddress wrappers.
    await client.token.instructions
        .createMint(
            { newMint: mint, decimals: 2, mintAuthority: authority.address },
            {
                systemProgram: { address: SYSTEM_PROGRAM_ADDRESS },
                tokenProgram: { address: TOKEN_PROGRAM_ADDRESS },
            },
        )
        .sendTransaction();

    // Then we expect the mint account to be owned by the token program.
    const mintAccount = await fetchMint(client.rpc, mint.address);
    expect(mintAccount).toMatchObject({ programAddress: TOKEN_PROGRAM_ADDRESS, data: { isInitialized: true } });
});

it('accepts address wrappers for the mint and freeze authorities', async () => {
    // Given a mint authority, a freeze authority and a mint account.
    const client = await createTestClient();
    const [mintAuthority, freezeAuthority, mint] = await Promise.all([
        generateKeyPairSigner(),
        generateKeyPairSigner(),
        generateKeyPairSigner(),
    ]);

    // When we create the mint passing the authorities as HasAddress wrappers.
    await client.token.instructions
        .createMint({
            newMint: mint,
            decimals: 2,
            mintAuthority: { address: mintAuthority.address },
            freezeAuthority: some({ address: freezeAuthority.address }),
        })
        .sendTransaction();

    // Then we expect the mint account to store the unwrapped authority addresses.
    const mintAccount = await fetchMint(client.rpc, mint.address);
    expect(mintAccount).toMatchObject({
        data: {
            mintAuthority: some(mintAuthority.address),
            freezeAuthority: some(freezeAuthority.address),
        },
    });
});

it('derives the mint address from the payer and a random seed by default', async () => {
    // Given a mint authority.
    const client = await createTestClient();
    const authority = await generateKeyPairSigner();

    // When we create two mints without providing a mint account.
    const createMintA = client.token.instructions.createMint({ decimals: 2, mintAuthority: authority.address });
    const createMintB = client.token.instructions.createMint({ decimals: 2, mintAuthority: authority.address });
    await createMintA.sendTransaction();
    await createMintB.sendTransaction();

    // Then both mints exist at the distinct addresses exposed by their plans.
    const [{ mint: mintA }, { mint: mintB }] = await Promise.all([createMintA, createMintB]);
    expect(mintA).not.toBe(mintB);
    for (const mint of [mintA, mintB]) {
        expect(await fetchMint(client.rpc, mint)).toMatchObject(<Account<Mint>>{
            address: mint,
            programAddress: TOKEN_PROGRAM_ADDRESS,
            data: { mintAuthority: some(authority.address), decimals: 2, isInitialized: true },
        });
    }
});

it('only requires the payer signature when deriving the mint address', async () => {
    // Given a client.
    const client = await createTestClient();

    // When we plan a transaction that creates a mint without providing a mint account.
    const message = await client.token.instructions
        .createMint({ decimals: 2, mintAuthority: client.payer.address })
        .planTransaction();

    // Then the payer is the only signer.
    const signers = message.instructions.flatMap(({ accounts = [] }) =>
        accounts.filter(({ role }) => isSignerRole(role)).map(({ address }) => address),
    );
    expect(new Set(signers)).toEqual(new Set([client.payer.address]));
});

it('creates a mint at an address derived from a provided seed', async () => {
    // Given a payer that is not the fee payer and an address derived from it.
    const client = await createTestClient();
    const payer = await generateKeyPairSigner();
    await client.airdrop(payer.address, lamports(1_000_000_000n));
    const seed = 'my-mint';
    const mint = await createAddressWithSeed({
        baseAddress: payer.address,
        programAddress: TOKEN_PROGRAM_ADDRESS,
        seed,
    });

    // When we create a mint using that address and seed.
    await client.token.instructions
        .createMint({ payer, newMint: { address: mint, seed }, decimals: 2, mintAuthority: payer.address })
        .sendTransaction();

    // Then the mint exists at that address.
    expect((await fetchMint(client.rpc, mint)).data.isInitialized).toBe(true);
});

it('derives the mint address using the token program override', async () => {
    // Given a client.
    const client = await createTestClient();

    // When we create a mint for a token program passed as a HasAddress wrapper.
    const createMint = client.token.instructions.createMint(
        { decimals: 2, mintAuthority: client.payer.address },
        { tokenProgram: { address: TOKEN_2022_PROGRAM_ADDRESS } },
    );
    await createMint.sendTransaction();

    // Then the mint is owned by that program.
    const { mint } = await createMint;
    expect((await fetchMint(client.rpc, mint)).programAddress).toBe(TOKEN_2022_PROGRAM_ADDRESS);
});

it('exposes the signer address as the mint when a signer is provided', async () => {
    // Given a mint signer.
    const client = await createTestClient();
    const newMint = await generateKeyPairSigner();

    // When we build a plan that creates a mint at this address.
    const plan = await client.token.instructions.createMint({
        newMint,
        decimals: 2,
        mintAuthority: client.payer.address,
    });

    // Then the plan exposes the signer's address.
    expect(plan.mint).toBe(newMint.address);
});
