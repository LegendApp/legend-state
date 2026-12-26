import {
    arrowFunctionExpression,
    jsxClosingElement,
    jsxClosingFragment,
    jsxElement,
    jsxExpressionContainer,
    jsxFragment,
    jsxIdentifier,
    jsxOpeningElement,
    jsxOpeningFragment,
    react,
} from '@babel/types';

export default function () {
    return {
        pre(this: any) {
            this.legendImports = new WeakMap<object, boolean>();
        },
        visitor: {
            ImportDeclaration: {
                enter(path: any, state: any) {
                    isLegendImport(path, state);
                },
            },
            JSXElement: {
                enter(
                    path: {
                        node: any;
                        scope: any;
                        replaceWith: (param: any) => any;
                        skip: () => void;
                        traverse: (path: any) => any;
                    },
                    state: any,
                ) {
                    const openingElement = path.node.openingElement;
                    if (openingElement.name.type !== 'JSXIdentifier' || react.isCompatTag(openingElement.name.name)) {
                        return;
                    }
                    const name = openingElement.name.name;
                    const binding = path.scope.getBinding(name);
                    if (!binding?.path.isImportSpecifier() || !isLegendImport(binding.path.parentPath, state)) {
                        return;
                    }
                    const imported = binding.path.node.imported;
                    const importedName = imported.name ?? imported.value;

                    if (importedName === 'Computed' || importedName === 'Memo' || importedName === 'Show') {
                        const children = removeEmptyText(path.node.children);
                        if (children.length === 0) return;

                        if (shouldWrapChildren(children)) {
                            const attrs = openingElement.attributes;
                            path.replaceWith(
                                jsxElement(
                                    jsxOpeningElement(jsxIdentifier(name), attrs),
                                    jsxClosingElement(jsxIdentifier(name)),
                                    [
                                        jsxExpressionContainer(
                                            arrowFunctionExpression(
                                                [],
                                                maybeWrapFragment(children, path.node.children),
                                            ),
                                        ),
                                    ],
                                ),
                            );
                        }
                    }
                },
            },
        },
    };
}

function isLegendImport(path: any, state: { legendImports: WeakMap<object, boolean> }) {
    let isLegend = state.legendImports.get(path);
    if (isLegend === undefined) {
        // Capture module identity before a later plugin rewrites the source.
        isLegend = path.node.source.value === '@legendapp/state/react';
        state.legendImports.set(path, isLegend);
    }
    return isLegend;
}

function shouldWrapChildren(children: any[]) {
    const [child] = children;
    if (child.type === 'JSXExpressionContainer') {
        const { type } = child.expression;
        if (type === 'ArrowFunctionExpression' || type === 'FunctionExpression') return false;
        // A lone reference may already be an observable or a function, so it is passed through as is
        if (children.length === 1 && (type === 'MemberExpression' || type === 'Identifier')) return false;
        return true;
    }
    return children.length > 1 || child.type === 'JSXElement' || child.type === 'JSXFragment';
}

function maybeWrapFragment(children: any[], allChildren: any[]) {
    if (children.length === 1) {
        const [child] = children;
        return child.type === 'JSXExpressionContainer' ? child.expression : child;
    }
    // Keep the original children so that a space between two of them is not lost
    return jsxFragment(jsxOpeningFragment(), jsxClosingFragment(), allChildren);
}

function removeEmptyText(nodes: any[]) {
    return nodes.filter((node) => !(node.type === 'JSXText' && node.value.trim().length === 0));
}
