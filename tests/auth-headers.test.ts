import { GrvtClient } from '../src/client/GrvtClient';
import { EGrvtEnvironment } from '../src/config/config';

describe('GrvtClient authenticated requests', () => {
  it('should pass auth headers to @grvt/client as a plain object', async () => {
    const client = new GrvtClient({ env: EGrvtEnvironment.DEV, apiKey: 'test' });
    const fundingAccountSummary = jest.fn().mockResolvedValue({});
    Object.assign(client, {
      cookie: { gravity: 'abc', expires: Date.now() / 1000 + 3600, XGrvtAccountId: '7' },
      tdgClient: { fundingAccountSummary },
    });

    await client.getFundingAccountSummary();

    const { headers } = fundingAccountSummary.mock.calls[0][0];
    // An AxiosHeaders instance is dropped when @grvt/client resolves a different axios version
    expect(Object.getPrototypeOf(headers)).toBe(Object.prototype);
    expect(headers).toEqual({
      'Content-Type': 'application/json',
      Cookie: 'gravity=abc',
      'X-Grvt-Account-Id': '7',
    });
  });
});
