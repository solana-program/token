import path from 'node:path';

import { systemProgram } from '@solana-program/system';
import {
    Address,
    SolanaErrorCode,
    TransactionSigner,
    address,
    createClient,
    generateKeyPairSigner,
    lamports,
} from '@solana/kit';
import { litesvm } from '@solana/kit-plugin-litesvm';
import { airdropSigner, generatedSigner } from '@solana/kit-plugin-signer';
import { expect } from 'vitest';

import {
    ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
    TOKEN_PROGRAM_ADDRESS,
    associatedTokenProgram,
    findAssociatedTokenPda,
    getTokenSize,
    tokenProgram,
} from '../src';

export const TOKEN_2022_PROGRAM_ADDRESS = address('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');

const TOKEN_BINARY_PATH = path.resolve(__dirname, '..', '..', '..', 'target', 'deploy', 'pinocchio_token_program.so');

// Built from `solana-program/associated-token-account` @ 078749f8b93e via
// `make build-sbf-pinocchio-program` (`cargo-build-sbf 4.6.0`, `platform-tools v1.58`).
// TODO: Drop this fixture and use LiteSVM's builtin once p-ATA ships in LiteSVM.
const ASSOCIATED_TOKEN_BINARY_PATH = path.resolve(
    __dirname,
    'fixtures',
    'pinocchio_associated_token_account_program.so',
);

export const createTestClient = () => {
    return createClient()
        .use(generatedSigner())
        .use(litesvm())
        .use(airdropSigner(lamports(1_000_000_000n)))
        .use(client => {
            // Load the compiled token and associated token programs into LiteSVM, replacing the
            // bundled builtins for all tests. System and Token-2022 programs use LiteSVM builtins.
            // This must run after the `litesvm()` plugin so that `client.svm` is available.
            client.svm.addProgramFromFile(TOKEN_PROGRAM_ADDRESS, TOKEN_BINARY_PATH);
            client.svm.addProgramFromFile(ASSOCIATED_TOKEN_PROGRAM_ADDRESS, ASSOCIATED_TOKEN_BINARY_PATH);
            return client;
        })
        .use(systemProgram())
        .use(tokenProgram())
        .use(associatedTokenProgram());
};

export type TestClient = Awaited<ReturnType<typeof createTestClient>>;

export const createToken = async (client: TestClient, mint: Address, owner: Address): Promise<Address> => {
    const space = BigInt(getTokenSize());
    const [rent, token] = await Promise.all([
        client.rpc.getMinimumBalanceForRentExemption(space).send(),
        generateKeyPairSigner(),
    ]);
    await client.sendTransaction([
        client.system.instructions.createAccount({
            newAccount: token,
            lamports: rent,
            space,
            programAddress: TOKEN_PROGRAM_ADDRESS,
        }),
        client.token.instructions.initializeAccount({ account: token.address, mint, owner }),
    ]);

    return token.address;
};

export const createTokenWithAmount = async (
    client: TestClient,
    mintAuthority: TransactionSigner,
    mint: Address,
    owner: Address,
    amount: bigint,
): Promise<Address> => {
    const space = BigInt(getTokenSize());
    const [rent, token] = await Promise.all([
        client.rpc.getMinimumBalanceForRentExemption(space).send(),
        generateKeyPairSigner(),
    ]);
    await client.sendTransaction([
        client.system.instructions.createAccount({
            newAccount: token,
            lamports: rent,
            space,
            programAddress: TOKEN_PROGRAM_ADDRESS,
        }),
        client.token.instructions.initializeAccount({ account: token.address, mint, owner }),
        client.token.instructions.mintTo({ mint, token: token.address, mintAuthority, amount }),
    ]);

    return token.address;
};

export const createTokenPdaWithAmount = async (
    client: TestClient,
    mintAuthority: TransactionSigner,
    mint: Address,
    owner: Address,
    amount: bigint,
    decimals: number,
): Promise<Address> => {
    await client.token.instructions.mintToATA({ owner, mint, mintAuthority, amount, decimals }).sendTransaction();
    const [token] = await findAssociatedTokenPda({ owner, mint, tokenProgram: TOKEN_PROGRAM_ADDRESS });
    return token;
};

export const expectInstructionError = async (promise: Promise<unknown>, code: SolanaErrorCode, customCode?: number) => {
    await expect(promise).rejects.toMatchObject({
        cause: {
            context: customCode === undefined ? { __code: code } : { __code: code, code: customCode },
        },
    });
};
