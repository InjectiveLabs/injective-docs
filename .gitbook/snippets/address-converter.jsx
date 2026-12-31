export const convertAddress = value => {
  const hexInput = /^0x/i.test(value)
  const alphabet = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"
  const checksum = words => {
    const prefix = Array.from("inj", c => c.charCodeAt(0))
    const expanded = [...prefix.map(n => n >> 5), 0, ...prefix.map(n => n & 31)]
    const generators = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3]
    let sum = 1
    for (const word of [...expanded, ...words]) {
      const top = sum >>> 25
      sum = ((sum & 0x1ffffff) << 5) ^ word
      for (let bit = 0; bit < 5; bit++) {
        if ((top >>> bit) & 1) sum ^= generators[bit]
      }
    }
    return sum
  }
  if (!value) return {}
  if (hexInput) {
    if (!/^0x[0-9a-f]{40}$/i.test(value)) return {error: "Use 0x followed by exactly 40 hexadecimal characters."}
    const bits = Array.from(value.slice(2), c => parseInt(c, 16).toString(2).padStart(4, "0")).join("")
    const words = bits.match(/.{5}/g).map(chunk => parseInt(chunk, 2))
    const sum = checksum([...words, 0, 0, 0, 0, 0, 0]) ^ 1
    const check = Array.from({length: 6}, (_, i) => (sum >>> (25 - 5 * i)) & 31)
    return {address: "inj1" + [...words, ...check].map(n => alphabet[n]).join("")}
  }
  if (!/^inj1/i.test(value)) return {error: "Use an Injective address starting with inj1 or an EVM address starting with 0x."}
  if (value.length !== 42 || (value !== value.toLowerCase() && value !== value.toUpperCase())) return {error: "Check the length and capitalization of the Injective address."}
  const words = Array.from(value.slice(4).toLowerCase(), c => alphabet.indexOf(c))
  if (words.includes(-1) || checksum(words) !== 1) return {error: "Invalid Injective address. Check the characters and Bech32 checksum."}
  const bits = words.slice(0, -6).map(n => n.toString(2).padStart(5, "0")).join("")
  return {address: "0x" + bits.match(/.{4}/g).map(chunk => parseInt(chunk, 2).toString(16)).join("")}
}

export const AddressConverter = ({initial = "", format, onUse, fieldName = "standalone"}) => {
  const [input, setInput] = useState(initial)
  const [notice, setNotice] = useState("")
  const value = input.trim()
  const {address, error} = convertAddress(value)
  const hexInput = /^0x/i.test(value)
  const target = format === "inj" ? (hexInput ? address : value.toLowerCase()) : (hexInput ? value : address)
  const update = text => {
    setInput(text)
    setNotice("")
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address)
      setNotice("Copied")
    } catch {
      setNotice("Select and copy the address manually.")
    }
  }
  const field = "mt-2 block w-full rounded-lg border border-zinc-300 bg-white p-3 font-mono text-sm text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
  return (
    <div className="my-5 rounded-xl border border-zinc-200 p-5 dark:border-zinc-700">
      <label className="block text-sm font-semibold">Public address
        <input className={field} value={input} placeholder="inj1… or 0x…" autoComplete="off" spellCheck={false} aria-invalid={Boolean(error)} aria-describedby={"address-feedback-" + fieldName} onChange={e => update(e.target.value)} />
      </label>
      <div className="my-3 flex gap-4 text-sm">
        {!onUse && <button type="button" onClick={() => update("inj1zg69v7ys40x77y352eufp27daufrg4ncemhxvc")}>Try an example</button>}
        <button type="button" disabled={!input} className="disabled:opacity-40" onClick={() => update("")}>Clear</button>
      </div>
      <div id={"address-feedback-" + fieldName} role="status" className="text-sm">{error || notice}</div>
      {address && <div className="mt-4 border-t pt-4">
        <label className="block text-sm font-semibold">{hexInput ? "Injective address" : "EVM address"}
          <input className={field} value={address} readOnly onFocus={e => e.target.select()} />
        </label>
        <div className="mt-3 flex flex-wrap items-center gap-4 text-sm">
          {onUse && <button type="button" className="rounded-lg border px-3 py-2 font-semibold" onClick={() => onUse(target)}>Use as {fieldName}</button>}
          <button style={{backgroundColor:"#1746a2",color:"#ffffff"}} className="rounded-lg px-4 py-2 font-semibold" type="button" onClick={copy}>Copy address</button>
          <button type="button" onClick={() => update(address)}>Reverse conversion</button>
        </div>
      </div>}
    </div>
  )
}


export const AddressPopup = ({initial = "", format, onUse, fieldName = "address"}) => {
  const dialog = useRef(null)
  const [open, setOpen] = useState(false)
  const applyAddress = value => {
    onUse(value)
    dialog.current.close()
  }
  return (
    <div className="my-2">
      <button type="button" aria-haspopup="dialog" className="text-sm font-semibold underline underline-offset-4" onClick={() => { setOpen(true); dialog.current.showModal() }}>
        {onUse ? "Convert " + fieldName + " address" : "Convert between Bech32 and hex"}
      </button>
      <dialog ref={dialog} aria-label="Convert addresses" onClose={() => setOpen(false)} className="m-auto w-full max-w-lg rounded-xl bg-white p-5 text-zinc-950 shadow-xl backdrop:bg-black/50 dark:bg-zinc-900 dark:text-white">
        <div className="flex items-center justify-between">
          <strong className="text-lg">Convert addresses</strong>
          <button type="button" className="rounded-lg border px-3 py-1 text-sm" onClick={() => dialog.current.close()}>Close</button>
        </div>
        <p className="text-sm">Public addresses only. Conversion runs locally. Verify the result against your wallet before using it.</p>
        {open && <AddressConverter initial={initial} fieldName={fieldName} format={format} onUse={onUse ? applyAddress : undefined} />}
      </dialog>
    </div>
  )
}
