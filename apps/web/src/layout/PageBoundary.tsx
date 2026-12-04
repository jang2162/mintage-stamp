import { Component, type ReactNode } from 'react'

import { t } from '../strings.ts'

/** 브라우저마다 다른, 동적 import 가 청크를 받지 못했을 때의 오류 문구. */
const CHUNK_ERROR = /dynamically imported module|Importing a module script failed|error loading dynamically imported module/i

export function isChunkLoadError(error: unknown): boolean {
  return error instanceof Error && CHUNK_ERROR.test(error.message)
}

type Props = { children: ReactNode; onReload?: () => void }
type State = { error: unknown }

/**
 * 화면 하나가 렌더나 청크 받기에 실패해도 틀(내비게이션)은 남긴다. 재배포로 옛 청크가 사라졌으면
 * 새로고침해야 새 index 를 받으므로 청크 오류일 때만 페이지를 다시 읽고, 그 밖에는 그 자리에서 다시 그린다.
 * 라우트가 바뀌면 Shell 이 key 로 새로 만들어 오류를 걷는다.
 */
export class PageBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: unknown): State {
    return { error }
  }

  retry = () => {
    if (isChunkLoadError(this.state.error)) (this.props.onReload ?? (() => window.location.reload()))()
    else this.setState({ error: null })
  }

  render() {
    if (this.state.error === null) return this.props.children
    return (
      <div role="alert" className="card flex flex-col items-start gap-3 p-5">
        <p className="m-0 font-semibold">{t('page.failed')}</p>
        <p className="m-0 text-muted">{isChunkLoadError(this.state.error) ? t('page.failedChunk') : t('page.failedRender')}</p>
        <button type="button" className="btn" onClick={this.retry}>
          {t('page.reload')}
        </button>
      </div>
    )
  }
}
