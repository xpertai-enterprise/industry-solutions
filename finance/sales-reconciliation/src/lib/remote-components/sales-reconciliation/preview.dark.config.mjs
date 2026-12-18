import preview from './preview.config.mjs'

export default {
  ...preview,
  views: undefined,
  title: 'Sales Reconciliation · Dark Remote View Preview',
  instanceId: 'sales-reconciliation-dark-preview',
  hostContext: {
    ...preview.hostContext,
    theme: {
      mode: 'dark',
      density: 'compact',
      tokens: {
        fontFamily: 'Inter, "PingFang SC", system-ui, sans-serif',
        colorBackground: '#0b0d10',
        colorForeground: '#f4f4f5',
        colorCard: '#14171c',
        colorCardForeground: '#f4f4f5',
        colorMuted: '#20242b',
        colorMutedForeground: '#aab0bb',
        colorBorder: '#303641',
        colorInput: '#3a414d',
        colorPrimary: '#2dd4bf',
        colorPrimaryForeground: '#042f2e',
        colorDestructive: '#fb7185',
        colorDestructiveBackground: '#341018',
        colorSuccess: '#34d399',
        colorSuccessBackground: '#0c2d24',
        radiusSm: '5px',
        radiusMd: '7px',
        radiusLg: '9px',
        fontSizeControl: '12px',
        fontSizeButton: '12px',
        fontSizeTable: '12px',
        controlHeight: '30px',
        buttonHeight: '30px',
        buttonHeightSm: '28px'
      }
    }
  }
}
