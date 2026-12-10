import { accountValueNode, conditionalValueNode, resolverValueNode, updateInstructionsVisitor } from 'codama';

export function updateAssociatedTokenResolvers() {
    return updateInstructionsVisitor({
        'associatedToken.createAssociatedTokenWithArgs': {
            arguments: {
                bump: {
                    defaultValue: resolverValueNode('resolveAssociatedTokenBump', {
                        dependsOn: [accountValueNode('ata')],
                    }),
                },
            },
        },
        'associatedToken.recoverNestedAssociatedToken': {
            accounts: {
                nestedTokenProgram: {
                    defaultValue: conditionalValueNode({
                        condition: resolverValueNode('hasRecoverNestedMultiSigners'),
                        ifTrue: accountValueNode('tokenProgram'),
                    }),
                },
            },
        },
    });
}

export default {
    idl: 'idl.json',
    before: [{ from: './codama.mjs#updateAssociatedTokenResolvers' }],
    scripts: {
        js: {
            from: '@codama/renderers-js',
            args: [
                'clients/js',
                {
                    kitImportStrategy: 'rootOnly',
                    syncPackageJson: true,
                    linkOverrides: {
                        resolvers: {
                            hasRecoverNestedMultiSigners: '../../associatedTokenResolvers',
                            resolveAssociatedTokenBump: '../../associatedTokenResolvers',
                        },
                    },
                    prettierOptions: {
                        arrowParens: 'avoid',
                        printWidth: 120,
                        singleQuote: true,
                        tabWidth: 4,
                        trailingComma: 'all',
                    },
                },
            ],
        },
    },
};
