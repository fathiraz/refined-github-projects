import { Children, cloneElement, createElement, type ReactElement, type ReactNode } from 'react'
import { vi } from 'vitest'

// The palette's rows are Primer's own ActionList, so tests check its real markup, not a copy.
// Only its own module graph loads: the whole package is slow enough to time a test out.
// Written against @primer/react 38.38.0. The path bypasses the package's `exports`, so a Primer
// upgrade that moves its dist files fails every render test at load.
const { ActionList } = await vi.importActual<typeof import('@primer/react')>(
  '../node_modules/@primer/react/dist/ActionList/index.js',
)

/**
 * Stands in for `@primer/react` in render tests. The real package imports `.css`
 * files from `node_modules`, which vitest cannot load, so a test that renders one
 * of our steps mocks it with this and keeps what the step itself decides: which
 * button is disabled, which text shows, what a click does.
 *
 *   vi.mock('@primer/react', async () => (await import('./primer-stub')).primerStub)
 *
 * A control keeps the props our code relies on (`disabled`, `onClick`, `value`,
 * `onChange`, `ref`) and drops Primer's styling props.
 */
type Props = Record<string, unknown> & { children?: ReactNode }

const host =
  (tag: string, extra: Record<string, unknown> = {}) =>
  ({ children, ...rest }: Props) => {
    const props = { ...rest, ...extra }
    for (const style of ['variant', 'size', 'block', 'sx', 'loading', 'leadingVisual', 'trailingVisual', 'labelWrap', 'validationStatus'])
      delete props[style]
    return createElement(tag, props, children)
  }

const Button = (props: Props) =>
  host('button', { type: 'button', 'data-variant': props.variant })(props)
// An icon button keeps its name (`aria-label`) and drops the icon component.
const IconButton = ({ icon: _icon, ...props }: Props) => Button(props)
const Input = host('input')
// A field with a trailing action (the token reveal) wraps the input and the action together.
const TextInput = Object.assign(
  ({ trailingAction, ...rest }: Props) =>
    trailingAction
      ? createElement('span', null, createElement(Input, rest), trailingAction as ReactNode)
      : createElement(Input, rest),
  { Action: (props: Props) => host('button', { type: 'button' })({ ...props, icon: undefined }) },
)
// A badge and an avatar keep the props a test reads: the colour and the size.
const Label = (props: Props) => host('span', { 'data-variant': props.variant })(props)
const Avatar = (props: Props) => host('img', { 'data-size': props.size })(props)
const Flash = (props: Props) => host('div', { 'data-variant': props.variant })(props)
// A dialog keeps what a test reads: its title and its subtitle.
const Dialog = ({ title, subtitle, children }: Props) =>
  createElement(
    'div',
    { role: 'dialog' },
    createElement('h2', { className: 'stub-dialog-title' }, title as ReactNode),
    subtitle ? createElement('p', { className: 'stub-dialog-subtitle' }, subtitle as ReactNode) : null,
    children,
  )
const FormControl = Object.assign(host('div'), {
  Label: host('label'),
  Caption: host('span'),
  Validation: host('span'),
})

export const primerStub = {
  ActionList,
  Avatar,
  Label,
  Button,
  IconButton,
  TextInput,
  Textarea: host('textarea'),
  Select: Object.assign(host('select'), { Option: host('option') }),
  Checkbox: host('input', { type: 'checkbox' }),
  Radio: host('input', { type: 'radio' }),
  RadioGroup: Object.assign(host('div'), { Label: host('span') }),
  // A button reports its index to `onChange`, as Primer's does.
  SegmentedControl: Object.assign(
    ({ children, onChange, ...rest }: Props) =>
      host('div')({
        ...rest,
        children: Children.map(children, (c, i) =>
          cloneElement(c as ReactElement<Props>, { onClick: () => (onChange as (i: number) => void)?.(i) }),
        ),
      }),
    {
    Button: host('button'),
    IconButton: host('button'),
    },
  ),
  ProgressBar: host('span'),
  // The tooltip text rides on the wrapper so a test can read it.
  Tooltip: ({ children, text }: Props) => createElement('span', { 'data-tooltip': text }, children),
  Spinner: host('span'),
  Dialog,
  Flash,
  FormControl,
  BaseStyles: host('div'),
  // Marked so a test can read a label's visible text apart from what only a screen reader hears.
  VisuallyHidden: host('span', { 'data-visually-hidden': '' }),
  registerPortalRoot: () => {},
}
