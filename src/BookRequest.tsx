import { useRef, useState, type FormEvent } from 'react'
import { BookPlus, Check, ImagePlus, LockKeyhole, Send, X, LoaderCircle } from 'lucide-react'
import { ApiError, Close, Modal, request } from './common'
import { compress } from './cover'
import './request.css'

export default function BookRequest({
  initialTitle,
  close,
}: {
  initialTitle: string
  close: () => void
}) {
  const [cover, setCover] = useState('')
  const [filename, setFilename] = useState('')
  const [processing, setProcessing] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState('')
  const [imageError, setImageError] = useState('')
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const retry = useRef<{ payload: string; clientId: string }>(null)
  const confirmation = useRef<HTMLHeadingElement>(null)

  async function choose(file?: File) {
    if (!file || processing || sending) return
    setProcessing(true)
    setImageError('')
    setError('')
    setCover('')
    try {
      setCover(await compress(file))
      setFilename(file.name)
    } catch (e) {
      setImageError(e instanceof Error ? e.message : 'Unable to open this image.')
    } finally {
      setProcessing(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (processing || sending || sent) return
    const fields = new FormData(event.currentTarget)
    const title = String(fields.get('title')).trim(),
      requester = String(fields.get('requester')).trim()
    if (!title || !requester) {
      const field = event.currentTarget.elements.namedItem(
        !title ? 'title' : 'requester',
      ) as HTMLInputElement
      field.focus()
      setError(!title ? 'Enter a book name.' : 'Enter your name.')
      return
    }
    const data = {
      title,
      requester,
      author: String(fields.get('author')).trim(),
      cover: cover || undefined,
    }
    setSending(true)
    setError('')
    try {
      const payload = JSON.stringify(data)
      if (retry.current?.payload !== payload) retry.current = { payload, clientId: crypto.randomUUID() }
      await request('requests', { ...data, clientId: retry.current.clientId })
      setSent(title)
      requestAnimationFrame(() => confirmation.current?.focus())
    } catch (e) {
      setError(
        e instanceof ApiError
          ? e.message
          : 'Couldn’t send your request. Check your connection and try again.',
      )
    } finally {
      setSending(false)
    }
  }
  return (
    <Modal
      label={sent ? 'Request sent' : 'Request a book'}
      kind="book-request"
      close={() => {
        if (!sending) close()
      }}
    >
      {!sending && <Close close={close} />}
      {sent ? (
        <div className="request-sent">
          <span className="request-symbol">
            <Check />
          </span>
          <h2 tabIndex={-1} ref={confirmation}>
            Request sent
          </h2>
          <p>
            The library team received your request for <strong>“{sent}”</strong>.
          </p>
          <button className="primary" onClick={close}>
            Done
          </button>
        </div>
      ) : (
        <form onSubmit={submit} aria-busy={sending}>
          <div className="request-title">
            <span className="request-symbol">
              <BookPlus />
            </span>
            <h2>Request a book</h2>
          </div>
          <p>What would you like to read next?</p>
          <fieldset disabled={sending}>
            <label className="field">
              Book name
              <input
                required
                name="title"
                maxLength={180}
                placeholder="e.g. Introduction to Algorithms"
                defaultValue={initialTitle.slice(0, 180)}
                autoComplete="off"
              />
            </label>
            <label className="field">
              <span>
                Author <small>(optional)</small>
              </span>
              <input name="author" maxLength={110} placeholder="Author’s name" autoComplete="off" />
            </label>
            <div className="field">
              <div>
                Cover image <small>(optional)</small>
              </div>
              <input
                hidden
                type="file"
                ref={input}
                aria-label="Cover image"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  void choose(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
              {cover ? (
                <div className="request-thumbnail">
                  <img src={cover} alt="Cover preview" />
                  <span>
                    {filename}
                    <button type="button" onClick={() => input.current?.click()}>
                      Change image
                    </button>
                  </span>
                  <button
                    aria-label="Remove cover"
                    type="button"
                    className="icon"
                    onClick={() => {
                      setCover('')
                      setFilename('')
                    }}
                  >
                    <X />
                  </button>
                </div>
              ) : (
                <button
                  className={'pick-cover' + (dragging ? ' dragging' : '')}
                  type="button"
                  disabled={processing}
                  onClick={() => input.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault()
                    setDragging(true)
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault()
                    setDragging(false)
                    void choose(e.dataTransfer.files[0])
                  }}
                >
                  {processing ? (
                    <>
                      <LoaderCircle className="spin" />
                      Preparing image…
                    </>
                  ) : (
                    <>
                      <ImagePlus />
                      <span>
                        <strong>Choose image</strong>
                        <span className="drag-text"> or drop it here</span>
                        <small>JPG, PNG or WebP · Up to 10 MB</small>
                      </span>
                    </>
                  )}
                </button>
              )}
              {imageError && <p role="alert">{imageError}</p>}
            </div>
            <label className="field">
              Your name
              <input
                required
                name="requester"
                maxLength={100}
                placeholder="Your name"
                autoComplete="name"
              />
            </label>
          </fieldset>
          <div className="request-privacy">
            <LockKeyhole />
            Only the library team can see your request.
          </div>
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={processing || sending}>
            {sending ? (
              <>
                <LoaderCircle className="spin" />
                Sending…
              </>
            ) : (
              <>
                <Send />
                Send request
              </>
            )}
          </button>
        </form>
      )}
    </Modal>
  )
}
