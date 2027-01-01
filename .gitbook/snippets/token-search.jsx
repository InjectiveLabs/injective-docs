export const TokenSearch = ({network}) => {
  const [query, setQuery] = useState("")
  const [results, setResults] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [pairs, setPairs] = useState({})
  const [share, setShare] = useState(null)
  const loaded = useRef(false)
  const test = network === "testnet"
  const explorer = test ? "https://testnet.blockscout.injective.network" : "https://blockscout.injective.network"
  const lcd = test ? "https://testnet.sentry.lcd.injective.network" : "https://sentry.lcd.injective.network"
  const term = query.trim()
  const address = value => /^0x[0-9a-fA-F]{40}$/.test(value)
  const api = "https://bff-api.injective.network/api/v1/tokens"
  const url = (page, value = term) => address(value)
    ? lcd + "/injective/erc20/v1beta1/token_pair_by_erc20_address?erc20_address=" + value
    : api + "?" + new URLSearchParams({network, search:value, page:String(page), limit:"1000"})
  const metadataUrl = denom => lcd + "/cosmos/bank/v1beta1/denoms_metadata_by_query_string?denom=" + encodeURIComponent(denom)
  const pairUrl = denom => lcd + "/injective/erc20/v1beta1/token_pair_by_denom?bank_denom=" + encodeURIComponent(denom)
  const get = async endpoint => {
    const response = await fetch(endpoint, {credentials:"omit", cache:"no-store", signal:AbortSignal.timeout(12000)})
    if (!response.ok) throw new Error()
    return response.json()
  }
  const prices = test ? "https://k8s.testnet.asset.injective.network" : "https://k8s.global.mainnet.asset.injective.network"
  const capUrl = denoms => {
    const params = new URLSearchParams({withPrice:"true",onlyActive:"true",fields:"denom,price.market_cap"})
    for (const denom of denoms) params.append("denoms",denom)
    return prices + "/asset-price/v2/denoms?" + params
  }
  const marketCaps = async tokens => {
    const caps = new Map()
    if (!tokens.length) return caps
    const denoms = tokens.map(token => token.denom)
    try {
      const {data} = await get(capUrl(denoms.length <= 20 ? denoms : []))
      for (const [key, entry] of Object.entries(data)) {
        const cap = Number(entry?.price?.market_cap)
        if (Number.isFinite(cap) && cap > 0) caps.set(entry.denom || key, cap)
      }
    } catch {}
    return caps
  }
  const copyResults = async () => {
    const link = new URL(window.location.pathname, window.location.origin)
    link.searchParams.set("network", network)
    link.searchParams.set("token", term)
    if (results.page > 1) link.searchParams.set("page", String(results.page))
    link.hash = "find-a-" + network + "-token"
    try {
      await navigator.clipboard.writeText(link.href)
      setShare({message:"Results link copied"})
    } catch {
      setShare({message:"Copy the link below", link:link.href})
    }
  }
  const search = async (page, value = term) => {
    if (busy || !value) return
    setShare(null)
    setBusy(true)
    setError("")
    try {
      const response = await get(url(1,value))
      if (address(value)) {
        const pair = response.token_pair
        if (!pair) {
          setResults(null)
          setError("No bank mapping returned. Check this contract directly on Blockscout.")
          return
        }
        if (!address(pair.erc20_address) || pair.erc20_address.toLowerCase() !== value.toLowerCase() || typeof pair.bank_denom !== "string" || !pair.bank_denom) throw new Error()
        const denom = pair.bank_denom
        let token = {denom, network, name:"Token API metadata unavailable"}
        try {
          const metadata = await get(api + "?" + new URLSearchParams({network, search:denom, limit:"10"}))
          token = metadata.data.find(t => t.network === network && t.denom === denom) || token
        } catch {}
        const caps = await marketCaps([token])
        setResults({page:1, pages:1, total:1, data:[token], caps})
        setPairs({[denom]:{address:pair.erc20_address}})
        return
      }
      const isDenom = /^(ibc\/|factory\/|peggy0x|erc20:|share\d)/i.test(value) || value.length >= 42
      const symbol = value.toLowerCase()
      const matches = []
      let batch = response
      for (let n = 1; ; n++) {
        const {data, pagination} = batch
        if (!Array.isArray(data) || !Number.isInteger(pagination?.total) || !data.every(t => t?.network === network && typeof t.denom === "string" && t.denom)) throw new Error()
        for (const token of data) {
          if (isDenom ? token.denom === value : token.symbol?.toLowerCase() === symbol) matches.push(token)
        }
        if (n >= (pagination.totalPages ?? Math.ceil(pagination.total / 1000))) break
        batch = await get(url(n + 1, value))
      }
      const caps = await marketCaps(matches)
      matches.sort((a,b) => (caps.get(b.denom) ?? 0) - (caps.get(a.denom) ?? 0))
      const pages = Math.max(1, Math.ceil(matches.length / 10))
      setResults({page:Math.min(page, pages), data:matches, total:matches.length, pages, caps})
      setPairs({})
    } catch {
      setError("Token search is unavailable. Open the API request or search Blockscout below.")
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (loaded.current) return
    loaded.current = true
    const params = new URLSearchParams(window.location.search)
    const value = params.get("token")?.trim()
    if ((params.get("network") || "mainnet") !== network || !value || value.length > 256) return
    const page = Number(params.get("page"))
    setQuery(value)
    search(Number.isSafeInteger(page) && page > 0 && page <= 100000 ? page : 1,value)
  }, [])
  const check = async denom => {
    const save = state => setPairs(prev => ({...prev, [denom]:state}))
    save({busy:true})
    try {
      const {token_pair:pair} = await get(pairUrl(denom))
      if (pair === null) return save({message:"The chain returned no ERC-20 pair for this denom."})
      if (pair?.bank_denom !== denom || !/^0x[0-9a-fA-F]{40}$/.test(pair.erc20_address)) throw new Error()
      save({address:pair.erc20_address})
    } catch {
      save({message:"Could not confirm this pair. Check the chain response directly."})
    }
  }
  const origin = token => {
    if (/^peggy0x[0-9a-fA-F]{40}$/.test(token.denom)) return test ? "Peggy testnet bridge" : "Ethereum via Peggy"
    if (token.denom.startsWith("ibc/")) return token.ibcTrace ? "IBC via " + token.ibcTrace.path + " (" + token.ibcTrace.baseDenom + ")" : "IBC"
    if (token.denom.startsWith("factory/")) return "TokenFactory denom. Check the creator and bridge for the underlying asset."
    if (token.denom.startsWith("erc20:")) return "ERC-20 on Injective. The denom alone does not identify its backing or bridge."
    return token.denom === "inj" ? "Native INJ" : "Origin unavailable"
  }
  const button = "rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50"
  return (
    <div className="my-4 rounded-xl border border-zinc-200 p-4 dark:border-zinc-700">
      <form onSubmit={event => {event.preventDefault(); search(1)}}>
        <label className="block text-sm font-semibold">
          {test ? "Testnet" : "Mainnet"} token symbol, contract or full bank denom
          <input className="my-2 block w-full rounded-lg border bg-transparent px-3 py-2" disabled={busy} value={query} placeholder="Enter a symbol, contract address or full denom" maxLength={256} spellCheck={false} onChange={event => {setQuery(event.target.value); setShare(null); setResults(null); setError("")}} />
        </label>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <button type="submit" disabled={busy || !term} className={button} style={{backgroundColor:"#1746a2",color:"#fff"}}>{busy ? "Searching…" : "Search tokens"}</button>
          {term && <a href={url(1)} target="_blank" rel="noopener noreferrer">Open API request</a>}
          <a href={explorer + (address(term) ? "/token/" + term : "/tokens?q=" + encodeURIComponent(term))} target="_blank" rel="noopener noreferrer">Blockscout tokens</a>
        </div>
      </form>
      <div role="status" className="mt-3 text-sm">{error || (results && (results.total ? results.total + (results.total === 1 ? " match. Page " : " matches. Page ") + results.page + " of " + results.pages : "No matches. Try another symbol or the full bank denom."))}</div>
      {results && <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
        <button type="button" className={button} disabled={busy} onClick={copyResults}>Copy results link</button>
        <span role="status">{share?.message}</span>
        {share?.link && <input className="w-full" aria-label="Results link" readOnly value={share.link} onFocus={e => e.target.select()} />}
      </div>}
      {results?.data.slice((results.page - 1) * 10, results.page * 10).map(token => {
        const cap = results.caps.get(token.denom)
        const pair = pairs[token.denom]
        const peggy = token.denom.startsWith("peggy") && address(token.denom.slice(5))
        const contract = pair?.address || (token.denom.startsWith("erc20:") && address(token.denom.slice(6)) ? token.denom.slice(6) : "")
        const creator = token.creator || (token.denom.startsWith("factory/") ? token.denom.split("/")[1] : "")
        return (
          <div key={token.denom} className="mt-4 border-t pt-4 text-sm" style={{overflowWrap:"anywhere"}}>
            <strong>{token.name || "Unnamed token"} ({token.symbol || "no symbol"})</strong>
            <div>Asset market cap {cap ? <a href={capUrl([token.denom])} target="_blank" rel="noopener noreferrer">{cap.toLocaleString("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0})}</a> : "unavailable"}</div>
            {typeof token.description === "string" && token.description && token.description !== token.name && <p>{token.description}</p>}
            <div className="my-2"><strong>Source</strong> {origin(token)}</div>
            {peggy && <div>Ethereum contract <code>{token.denom.slice(5)}</code></div>}
            {creator && <div>Creator <code>{creator}</code></div>}
            {contract && <div>Injective ERC-20 <a href={explorer + "/token/" + contract} target="_blank" rel="noopener noreferrer">{contract}</a></div>}
            <div className="my-2">Decimals {token.decimals ?? "unknown"} / Token API status {token.tokenVerification || "unknown"}</div>
            <div>Bank denom</div>
            <code className="break-all">{token.denom}</code>
            <details className="my-2">
              <summary>Token metadata</summary>
              {token.tokenType && <div>Token type {token.tokenType}</div>}
              {token.coinGeckoId && <div>CoinGecko ID {token.coinGeckoId}</div>}
              <a href={metadataUrl(token.denom)} target="_blank" rel="noopener noreferrer">On-chain bank metadata</a>
              {contract && <div><a href={explorer + "/address/" + contract + "?tab=contract"} target="_blank" rel="noopener noreferrer">Contract source on Blockscout</a></div>}
              <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-all">{JSON.stringify(token,null,2)}</pre>
            </details>
            <div className="my-2 flex flex-wrap items-center gap-3">
              <button type="button" className={button} disabled={pair?.busy} onClick={() => check(token.denom)}>{pair?.busy ? "Checking…" : "Check ERC-20 pair"}</button>
              <a href={pairUrl(token.denom)} target="_blank" rel="noopener noreferrer">Chain response</a>
            </div>
            <div role="status">{pair?.address ? "The chain returned the mapping shown above." : pair?.message}</div>
          </div>
        )
      })}
      {results?.pages > 1 && <div className="mt-4 flex gap-3">
        <button className={button} type="button" disabled={busy || results.page <= 1} onClick={() => {setShare(null); setResults({...results,page:results.page-1})}}>Previous</button>
        <button className={button} type="button" disabled={busy || results.page >= results.pages} onClick={() => {setShare(null); setResults({...results,page:results.page+1})}}>Next</button>
      </div>}
    </div>
  )
}
