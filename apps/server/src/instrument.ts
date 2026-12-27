import { checkConfig } from '@sillplate/config'
import { telemetryConfig } from '@sillplate/telemetry/config'
import type { TelemetryValues } from '@sillplate/telemetry/config'
import { startTelemetry } from '@sillplate/telemetry/otel'
import pkg from '../package.json' with { type: 'json' }

// `node --import` 로 앱보다 먼저 돈다. 계측할 모듈을 여기서 불러오면 훅이 걸리기 전에 로드되므로 텔레메트리 변수만 읽는다.
// 값이 틀리면 텔레메트리 없이 넘어간다. 오류는 명령이 설정 전체를 검증할 때 알린다.
const result = checkConfig({ core: [telemetryConfig] })
const values = result.ok ? (result.values as TelemetryValues) : {}

export const telemetry = await startTelemetry({
  serviceName: values.OTEL_SERVICE_NAME ?? 'mintage-stamp',
  serviceVersion: pkg.version,
  endpoint: values.OTEL_EXPORTER_OTLP_ENDPOINT,
})
