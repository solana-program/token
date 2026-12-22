import { getCreateAccountInstruction, getCreateAccountWithSeedInstruction } from '@solana-program/system';
import {
    Address,
    ClientWithGetMinimumBalance,
    createAddressWithSeed,
    getBase58Decoder,
    HasAddress,
    InstructionPlan,
    OptionOrNullable,
    sequentialInstructionPlan,
    TransactionSigner,
} from '@solana/kit';

import { getInitializeMint2Instruction, getMintSize, TOKEN_PROGRAM_ADDRESS } from './generated';
import { MakeOptional } from './types';

export type MintWithSeed = {
    /** Mint address derived from a payer, a seed and a token program. */
    address: Address;
    /** The seed used to derive the address. */
    seed: string;
};

export type CreateMintInstructionPlanInput = {
    /** Funding account (must be a system account). */
    payer: TransactionSigner;
    /**
     * New mint account to create. Either a signer for the mint address, or an address derived from the
     * payer and a seed using `createAddressWithSeed`, which only requires the payer's signature.
     *
     * Use a signer if the mint itself must be able to sign later, e.g. to withdraw its excess lamports
     * once the mint authority has been revoked.
     */
    newMint: TransactionSigner | MintWithSeed;
    /** Number of base 10 digits to the right of the decimal place. */
    decimals: number;
    /** The authority/multisignature to mint tokens. */
    mintAuthority: Address | HasAddress;
    /** The optional freeze authority/multisignature of the mint. */
    freezeAuthority?: OptionOrNullable<Address | HasAddress>;
    /**
     * Optional override for the amount of Lamports to fund the mint account with.
     * @default enough to make the account rent-exempt (currently 1,461,600 Lamports)
     *  */
    mintAccountLamports?: number;
};

export type CreateMintInstructionPlanConfig = {
    systemProgram?: Address | HasAddress;
    tokenProgram?: Address | HasAddress;
};

export type CreateMintInstructionPlan = InstructionPlan & {
    /** Address of the mint account created by the plan. */
    readonly mint: Address;
};

/**
 * Creates and initializes a new mint account.
 *
 * When `newMint` is omitted, the mint address is derived from the payer and a random seed.
 *
 * @example
 * ```ts
 * const plan = await getCreateMintInstructionPlan(client, { payer, decimals: 6, mintAuthority });
 * await client.sendTransaction(plan);
 * console.log(plan.mint);
 * ```
 */
export async function getCreateMintInstructionPlan(
    client: ClientWithGetMinimumBalance,
    input: MakeOptional<CreateMintInstructionPlanInput, 'newMint'>,
    config?: CreateMintInstructionPlanConfig,
): Promise<CreateMintInstructionPlan> {
    const { payer } = input;
    const space = getMintSize();
    const tokenProgram = config?.tokenProgram ?? TOKEN_PROGRAM_ADDRESS;
    const systemProgramConfig = { programAddress: config?.systemProgram };
    const lamports = input.mintAccountLamports ?? (await client.getMinimumBalance(space));
    const newMint = input.newMint ?? (await generateMintWithSeed(payer.address, tokenProgram));
    const plan = sequentialInstructionPlan([
        'seed' in newMint
            ? getCreateAccountWithSeedInstruction(
                  {
                      payer,
                      newAccount: newMint.address,
                      base: payer.address,
                      seed: newMint.seed,
                      amount: lamports,
                      space,
                      programAddress: tokenProgram,
                  },
                  systemProgramConfig,
              )
            : getCreateAccountInstruction(
                  { payer, newAccount: newMint, lamports, space, programAddress: tokenProgram },
                  systemProgramConfig,
              ),
        getInitializeMint2Instruction(
            {
                mint: newMint.address,
                decimals: input.decimals,
                mintAuthority: input.mintAuthority,
                freezeAuthority: input.freezeAuthority,
            },
            {
                programAddress: config?.tokenProgram,
            },
        ),
    ]);
    return Object.freeze({ ...plan, mint: newMint.address });
}

/** Derives a mint address from the payer and a random seed of at most 10 characters. */
async function generateMintWithSeed(payer: Address, tokenProgram: Address | HasAddress): Promise<MintWithSeed> {
    const seed = getBase58Decoder().decode(crypto.getRandomValues(new Uint8Array(7)));
    const address = await createAddressWithSeed({
        baseAddress: payer,
        programAddress: typeof tokenProgram === 'string' ? tokenProgram : tokenProgram.address,
        seed,
    });
    return { address, seed };
}
