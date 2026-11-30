// The values a fork changes to run this backend as another product: identity, not copy text. Lambdas import it
// too, so it imports nothing. A test fails when the display name appears anywhere else.
export const projectConfig = {
  displayName: 'Sampleco',
  // The GitHub organization that holds platform-config, which CI publishes to.
  githubOrg: 'sampleco',
  // The kebab form, as every infrastructure identifier carries it.
  identifier: 'sampleco',
  // The CloudWatch namespace of the metrics a Lambda publishes itself (`RouteFaults`).
  metricNamespace: 'Sampleco',
  // The reverse-domain OAuth redirect scheme of the mobile app. Never a bare scheme: any other app on the device can
  // register the same one.
  mobileScheme: 'com.sampleco.app',
  // The web app origins email links may open, per environment. An invitation opens the origin it was sent from when
  // that origin is listed here; otherwise the first one, so a link never points at an unknown site.
  webAppOrigins: {
    main: ['https://main.example.com', 'http://localhost:4321'],
    prod: ['https://example.com'],
    sandbox: ['http://localhost:4321'],
  },
} as const
