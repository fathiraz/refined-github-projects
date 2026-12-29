import { createElement, type ReactNode } from 'react'
import { vi } from 'vitest'

// The palette's rows are Primer's own ActionList, so tests check its real markup, not a copy.
// Only its own module graph loads: the whole package is slow enough to time a test out.
// Written against @primer/react 38.38.0. The path bypasses the package's `exports`, so a Primer
// upgrade that moves its dist files fails every render test at load.
const actual = <T>(path: string) => vi.importActual<T>(`../node_modules/@primer/react/dist/${path}`)
type Primer = typeof import('@primer/react')
const { ActionList } = await actual<Primer>('ActionList/index.js')
// The queue card's bar and spinner and the rename control are Primer's own too, so a test reads
// their real roles, names and values (`progressbar`, `aria-valuenow`, the selected button).
const { ProgressBar } = await actual<Primer>('ProgressBar/index.js')
const { default: Spinner } = await actual<{ default: Primer['Spinner'] }>('Spinner/Spinner.js')
const { SegmentedControl } = await actual<Primer>('SegmentedControl/SegmentedControl.js')
// A message is Primer's own Banner too: a `section` named by its title, so a test asserts the
// landmark a screen reader hears, and how many there are on one surface.
const { Banner } = await actual<Primer>('Banner/index.js')
// A test that reads a field's validation message takes Primer's own FormControl and TextInput,
// which wire the message to the input (`aria-describedby`, `aria-invalid`) the way a browser sees it.
export const { default: realFormControl } = await actual<{ default: Primer['FormControl'] }>(
  'FormControl/FormControl.js',
)
export const { default: realTextInput } = await actual<{ default: Primer['TextInput'] }>(
  'TextInput/TextInput.js',
)
// A form's checkbox and its multi-line field are Primer's own too, so a test
// reads each one's real name and state (`role=checkbox`, `checked`, the label that names a
// textarea). IconButton stays a stand-in: Primer's names it through a Tooltip, which no test
// here needs to read.
const { default: Checkbox } = await actual<{ default: Primer['Checkbox'] }>('Checkbox/Checkbox.js')
const { default: Textarea } = await actual<{ default: Primer['Textarea'] }>('Textarea/Textarea.js')
const { useAnchoredPosition } = await actual<Primer>('hooks/useAnchoredPosition.js')
const { AnchoredOverlay } = await actual<Primer>('AnchoredOverlay/AnchoredOverlay.js')
const { default: ToggleSwitch } = await actual<{ default: Primer['ToggleSwitch'] }>(
  'ToggleSwitch/ToggleSwitch.js',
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
    for (const style of [
      'variant',
      'size',
      'block',
      'sx',
      'loading',
      'leadingVisual',
      'trailingVisual',
      'labelWrap',
      'validationStatus',
    ])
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
    subtitle
      ? createElement('p', { className: 'stub-dialog-subtitle' }, subtitle as ReactNode)
      : null,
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
  Textarea,
  Select: Object.assign(host('select'), { Option: host('option') }),
  Checkbox,
  Radio: host('input', { type: 'radio' }),
  RadioGroup: Object.assign(host('div'), { Label: host('span'), Validation: host('span') }),
  SegmentedControl,
  ProgressBar,
  // The tooltip text rides on the wrapper so a test can read it.
  Tooltip: ({ children, text }: Props) => createElement('span', { 'data-tooltip': text }, children),
  Spinner,
  Dialog,
  Banner,
  Flash,
  FormControl: realFormControl,
  BaseStyles: host('div'),
  // Marked so a test can read a label's visible text apart from what only a screen reader hears.
  VisuallyHidden: host('span', { 'data-visually-hidden': '' }),
  AnchoredOverlay,
  ToggleSwitch,
  useAnchoredPosition,
  registerPortalRoot: () => {},
}
