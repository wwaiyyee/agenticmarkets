export class ServiceUnavailableError extends Error {
  readonly code = "SERVICE_UNAVAILABLE" as const;
  readonly status = 503 as const;

  constructor(message: string) {
    super(message);
    this.name = "ServiceUnavailableError";
  }
}

export class ConfigError extends Error {
  readonly code = "CONFIG_ERROR" as const;

  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}
