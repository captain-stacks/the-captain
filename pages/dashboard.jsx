import { useState, useEffect } from 'react'
import Head from 'next/head'

function formatFileSize(bytes) {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}

function formatDate(dateString) {
  return new Date(dateString).toLocaleString()
}

export default function Dashboard() {
  const [opmlFiles, setOpmlFiles] = useState([])
  const [followsFiles, setFollowsFiles] = useState([])
  const [selectedOpml, setSelectedOpml] = useState(null)
  const [selectedFollow, setSelectedFollow] = useState(null)
  const [comparison, setComparison] = useState(null)
  const [comparingFile, setComparingFile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const loadOpmlFiles = async () => {
    try {
      const res = await fetch('/api/dashboard/opml')
      const data = await res.json()
      if (res.ok) {
        setOpmlFiles(data.files)
      } else {
        setError(data.error)
      }
    } catch (err) {
      setError(err.message)
    }
  }

  const loadFollowsFiles = async () => {
    try {
      const res = await fetch('/api/dashboard/follows')
      const data = await res.json()
      if (res.ok) {
        setFollowsFiles(data.files)
      } else {
        setError(data.error)
      }
    } catch (err) {
      setError(err.message)
    }
  }

  useEffect(() => {
    const loadAll = async () => {
      setLoading(true)
      await Promise.all([loadOpmlFiles(), loadFollowsFiles()])
      setLoading(false)
    }
    loadAll()
  }, [])

  const handleDeleteOpml = async (filename) => {
    if (!confirm(`Delete ${filename}?`)) return
    
    try {
      const res = await fetch(`/api/dashboard/opml?filename=${encodeURIComponent(filename)}`, {
        method: 'DELETE'
      })
      const data = await res.json()
      if (res.ok) {
        await loadOpmlFiles()
        if (selectedOpml?.filename === filename) {
          setSelectedOpml(null)
        }
      } else {
        setError(data.error)
      }
    } catch (err) {
      setError(err.message)
    }
  }

  const handleDeleteFollow = async (filename) => {
    if (!confirm(`Delete ${filename}?`)) return
    
    try {
      const res = await fetch(`/api/dashboard/follows?filename=${encodeURIComponent(filename)}`, {
        method: 'DELETE'
      })
      const data = await res.json()
      if (res.ok) {
        await loadFollowsFiles()
        if (selectedFollow?.filename === filename) {
          setSelectedFollow(null)
        }
      } else {
        setError(data.error)
      }
    } catch (err) {
      setError(err.message)
    }
  }

  const handleViewOpml = async (filename) => {
    try {
      const res = await fetch(`/api/dashboard/opml/${encodeURIComponent(filename)}`)
      const data = await res.json()
      if (res.ok) {
        setSelectedOpml({ filename, content: data.content })
      } else {
        setError(data.error)
      }
    } catch (err) {
      setError(err.message)
    }
  }

  const handleViewFollow = async (filename) => {
    try {
      const res = await fetch(`/api/dashboard/follows/${encodeURIComponent(filename)}`)
      const data = await res.json()
      if (res.ok) {
        setSelectedFollow({ filename, content: data.content })
      } else {
        setError(data.error)
      }
    } catch (err) {
      setError(err.message)
    }
  }

  const handleCompareOpml = async (filename) => {
    if (!filename.endsWith('.opml')) {
      setError('Can only compare OPML files')
      return
    }

    setComparingFile(filename)
    setComparison(null)
    setError(null)

    try {
      const res = await fetch(`/api/dashboard/opml/${encodeURIComponent(filename)}/compare`)
      const data = await res.json()
      if (res.ok) {
        setComparison(data)
      } else {
        setError(data.error)
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setComparingFile(null)
    }
  }

  if (loading) {
    return (
      <>
        <Head>
          <title>Dashboard | The Captain's website</title>
          <link rel="stylesheet" href="/main.css" />
        </Head>
        <main>
          <h1>Dashboard</h1>
          <p>Loading...</p>
        </main>
      </>
    )
  }

  return (
    <>
      <Head>
        <title>Dashboard | The Captain's website</title>
        <link rel="stylesheet" href="/main.css" />
      </Head>
      <main>
        <h1>Dashboard</h1>
        
        {error && (
          <div style={{ padding: '1em', background: '#4a2a2a', border: '1px solid #8a4a4a', marginBottom: '1em' }}>
            <strong>Error:</strong> {error}
            <button onClick={() => setError(null)} style={{ marginLeft: '1em' }}>Dismiss</button>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2em', marginTop: '2em' }}>
          {/* OPML Files Section */}
          <section>
            <h2>OPML Files</h2>
            <button onClick={loadOpmlFiles} style={{ marginBottom: '1em' }}>Refresh</button>
            <div style={{ border: '1px solid #444', padding: '1em', maxHeight: '400px', overflowY: 'auto' }}>
              {opmlFiles.length === 0 ? (
                <p>No OPML files found</p>
              ) : (
                <ul style={{ listStyle: 'none', padding: 0 }}>
                  {opmlFiles.map((file) => (
                    <li key={file.name} style={{ marginBottom: '0.5em', padding: '0.5em', background: '#1a1a1a' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <strong>{file.name}</strong>
                          <div style={{ fontSize: '0.85em', color: '#aaa', marginTop: '0.25em' }}>
                            {formatFileSize(file.size)} • {formatDate(file.modified)}
                          </div>
                        </div>
                        <div>
                          {file.name.endsWith('.opml') && (
                            <button 
                              onClick={() => handleCompareOpml(file.name)} 
                              style={{ marginRight: '0.5em' }}
                              disabled={comparingFile === file.name}
                            >
                              {comparingFile === file.name ? 'Comparing...' : 'Compare'}
                            </button>
                          )}
                          <button onClick={() => handleViewOpml(file.name)} style={{ marginRight: '0.5em' }}>
                            View
                          </button>
                          <button onClick={() => handleDeleteOpml(file.name)}>
                            Delete
                          </button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {selectedOpml && (
              <div style={{ marginTop: '1em', border: '1px solid #444', padding: '1em' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5em' }}>
                  <strong>{selectedOpml.filename}</strong>
                  <button onClick={() => setSelectedOpml(null)}>Close</button>
                </div>
                <pre style={{ 
                  background: '#0a0a0a', 
                  padding: '1em', 
                  overflow: 'auto', 
                  maxHeight: '300px',
                  fontSize: '0.85em'
                }}>
                  {selectedOpml.content}
                </pre>
              </div>
            )}
          </section>

          {/* Follows Files Section */}
          <section>
            <h2>Follows Files</h2>
            <button onClick={loadFollowsFiles} style={{ marginBottom: '1em' }}>Refresh</button>
            <div style={{ border: '1px solid #444', padding: '1em', maxHeight: '400px', overflowY: 'auto' }}>
              {followsFiles.length === 0 ? (
                <p>No follows files found</p>
              ) : (
                <ul style={{ listStyle: 'none', padding: 0 }}>
                  {followsFiles.map((file) => (
                    <li key={file.name} style={{ marginBottom: '0.5em', padding: '0.5em', background: '#1a1a1a' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <strong>{file.name}</strong>
                          <div style={{ fontSize: '0.85em', color: '#aaa', marginTop: '0.25em' }}>
                            {formatFileSize(file.size)} • {formatDate(file.modified)}
                          </div>
                        </div>
                        <div>
                          <button onClick={() => handleViewFollow(file.name)} style={{ marginRight: '0.5em' }}>
                            View
                          </button>
                          <button onClick={() => handleDeleteFollow(file.name)}>
                            Delete
                          </button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {selectedFollow && (
              <div style={{ marginTop: '1em', border: '1px solid #444', padding: '1em' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5em' }}>
                  <strong>{selectedFollow.filename}</strong>
                  <button onClick={() => setSelectedFollow(null)}>Close</button>
                </div>
                <pre style={{ 
                  background: '#0a0a0a', 
                  padding: '1em', 
                  overflow: 'auto', 
                  maxHeight: '300px',
                  fontSize: '0.85em'
                }}>
                  {selectedFollow.content}
                </pre>
              </div>
            )}
          </section>
        </div>

        {/* Comparison Results */}
        {comparison && (
          <section style={{ marginTop: '2em', border: '1px solid #444', padding: '1em' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1em' }}>
              <h2>Comparison: {comparison.opml.filename}</h2>
              <button onClick={() => setComparison(null)}>Close</button>
            </div>
            
            <div style={{ marginBottom: '1em', padding: '0.75em', background: '#1a1a1a', borderRadius: '3px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '1em', marginBottom: '1em' }}>
                <div>
                  <strong>OPML Feeds:</strong> {comparison.opml.count}
                </div>
                <div>
                  <strong>Follows Files:</strong> {comparison.follows.count}
                </div>
                <div>
                  <strong>Matches:</strong> {comparison.comparison.matches}
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1em' }}>
                <div>
                  <strong style={{ color: '#ff6b6b' }}>Only in OPML:</strong> {comparison.comparison.onlyInOpml}
                </div>
                <div>
                  <strong style={{ color: '#ffd93d' }}>Only in Follows:</strong> {comparison.comparison.onlyInFollows}
                </div>
              </div>
            </div>

            {comparison.onlyInOpml.length > 0 && (
              <div style={{ marginBottom: '1em' }}>
                <h3 style={{ color: '#ff6b6b' }}>Only in OPML ({comparison.onlyInOpml.length})</h3>
                <div style={{ border: '1px solid #444', padding: '0.5em', maxHeight: '200px', overflowY: 'auto' }}>
                  <ul style={{ listStyle: 'none', padding: 0 }}>
                    {comparison.onlyInOpml.map((feed, idx) => (
                      <li key={idx} style={{ marginBottom: '0.5em', padding: '0.5em', background: '#2a1a1a' }}>
                        <div><strong>{feed.title}</strong></div>
                        {feed.rss && <div style={{ fontSize: '0.85em', color: '#aaa' }}>RSS: {feed.rss}</div>}
                        {feed.html && <div style={{ fontSize: '0.85em', color: '#aaa' }}>HTML: {feed.html}</div>}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {comparison.onlyInFollows.length > 0 && (
              <div style={{ marginBottom: '1em' }}>
                <h3 style={{ color: '#ffd93d' }}>Only in Follows ({comparison.onlyInFollows.length})</h3>
                <div style={{ border: '1px solid #444', padding: '0.5em', maxHeight: '200px', overflowY: 'auto' }}>
                  <ul style={{ listStyle: 'none', padding: 0 }}>
                    {comparison.onlyInFollows.map((feed, idx) => (
                      <li key={idx} style={{ marginBottom: '0.5em', padding: '0.5em', background: '#2a2a1a' }}>
                        <div><strong>{feed.title}</strong> ({feed.filename})</div>
                        {feed.rss && <div style={{ fontSize: '0.85em', color: '#aaa' }}>RSS: {feed.rss}</div>}
                        {feed.html && <div style={{ fontSize: '0.85em', color: '#aaa' }}>HTML: {feed.html}</div>}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {comparison.matches.length > 0 && (
              <div>
                <h3>Matches ({comparison.matches.length})</h3>
                <div style={{ border: '1px solid #444', padding: '0.5em', maxHeight: '300px', overflowY: 'auto' }}>
                  <ul style={{ listStyle: 'none', padding: 0 }}>
                    {comparison.matches
                      .filter(m => m.titleDiffers)
                      .map((match, idx) => (
                        <li key={idx} style={{ marginBottom: '0.5em', padding: '0.5em', background: '#1a2a1a' }}>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5em' }}>
                            <div>
                              <div style={{ fontSize: '0.85em', color: '#aaa', marginBottom: '0.25em' }}>OPML:</div>
                              <strong>{match.opml.title}</strong>
                            </div>
                            <div>
                              <div style={{ fontSize: '0.85em', color: '#aaa', marginBottom: '0.25em' }}>Follows:</div>
                              <strong>{match.follows.title}</strong> ({match.follows.filename})
                            </div>
                          </div>
                          {(match.opml.rss || match.follows.rss) && (
                            <div style={{ fontSize: '0.85em', color: '#aaa', marginTop: '0.25em' }}>
                              RSS: {match.opml.rss || match.follows.rss}
                            </div>
                          )}
                        </li>
                      ))}
                  </ul>
                  {comparison.matches.filter(m => !m.titleDiffers).length > 0 && (
                    <div style={{ marginTop: '1em', padding: '0.5em', fontSize: '0.9em', color: '#aaa' }}>
                      {comparison.matches.filter(m => !m.titleDiffers).length} feeds match exactly
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>
        )}
      </main>
      <style jsx>{`
        button {
          background: #2976d3;
          color: #e1e1e1;
          border: none;
          padding: 0.5em 1em;
          cursor: pointer;
          border-radius: 3px;
        }
        button:hover:not(:disabled) {
          background: #1f5ba8;
        }
        button:active:not(:disabled) {
          background: #164a8a;
        }
        button:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }
      `}</style>
    </>
  )
}

