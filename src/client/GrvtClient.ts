import { signTransfer } from '../signing/transfer';
import { EGrvtEnvironment, IGrvtConfig } from '../config/config';
import { GrvtBaseClient } from './GrvtBaseClient';
import { AxiosRequestConfig } from 'axios';
import { TDG, MDG } from '@grvt/client';
import {
  IApiWithdrawalRequest,
  IApiTransferResponse,
  IApiDepositHistoryRequest,
  IApiDepositHistoryResponse,
  IApiWithdrawalHistoryRequest,
  IApiWithdrawalHistoryResponse,
  IApiSubAccountSummaryResponse,
  IApiFundingAccountSummaryResponse,
  IApiTransferHistoryRequest,
  IApiTransferHistoryResponse,
  IApiSubAccountSummaryRequest,
  IApiTransferRequest,
  IAckResponse,
} from '@grvt/client/interfaces';
import { Wallet } from 'ethers';
import { EChain } from '../types/chain';
import { ITransferMetadata } from '../types/transfer';
import { signWithdrawal } from '../signing/withdraw';
import { DepositService } from '../services/deposit';
import {
  IDepositOptions,
  IApiDepositApprovalRequest,
  IDepositApprovalResponse,
} from '../types/deposit';
import { ISigningOptions } from '../types/signature';
import { validateISignature } from '../signing/validation';
import * as sanitizer from '../api/sanitizer';
import { validateRequiredTimeRange } from '../api/validator';
import {
  IKYACheckRhinoSDADepositRequest,
  IKYACheckRhinoSDADepositResponse,
  EKYACheckStatus,
} from '../types/kya';

export class GrvtClient extends GrvtBaseClient {
  protected tdgClient: TDG;
  protected mdgClient: MDG;
  protected wallet?: Wallet;
  protected tradesBaseUrl: string;
  protected marketDataBaseUrl: string;
  private depositService: DepositService;

  constructor(config: IGrvtConfig) {
    super(config);
    this.tradesBaseUrl = `https://trades.${this.domain}`;
    this.marketDataBaseUrl = `https://market-data.${this.domain}`;
    this.tdgClient = new TDG({
      host: this.tradesBaseUrl,
    });
    this.mdgClient = new MDG({
      host: this.marketDataBaseUrl,
    });
    if (config.apiSecret) {
      this.wallet = new Wallet(config.apiSecret);
    }
    this.depositService = new DepositService(this, config.env);
  }

  /**
   * Get funding account summary
   * @returns Promise with funding account summary data
   */
  async getFundingAccountSummary(): Promise<IApiFundingAccountSummaryResponse> {
    const config = await this.authenticatedEndpoint();
    return this.tdgClient.fundingAccountSummary(config);
  }

  /**
   * Get sub account summary
   * @returns Promise with sub account summary data
   */
  async getSubAccountSummary(
    request: IApiSubAccountSummaryRequest
  ): Promise<IApiSubAccountSummaryResponse> {
    const config = await this.authenticatedEndpoint();
    return this.tdgClient.subAccountSummary(request, config);
  }

  /**
   * Withdraw funds from the account
   * @param request - Withdrawal request
   * @param options - Signing options, if not provided, nonce will be generated randomly and expiration will be 24 hours from now
   * @returns Promise with withdrawal response
   */
  async withdraw(request: IApiWithdrawalRequest, options?: ISigningOptions): Promise<IAckResponse> {
    const config = await this.authenticatedEndpoint();
    if (!request.signature) {
      if (!this.wallet) {
        throw new Error('signing requires API secret');
      }
      const withdrawalSignature = await signWithdrawal(
        request,
        this.wallet,
        this.config.env,
        options
      );
      request.signature = withdrawalSignature;
    } else {
      validateISignature(request.signature);
    }
    return this.tdgClient.withdrawal(request, config);
  }

  /**
   * Transfer funds between accounts
   * @param request - Transfer request
   * @param metadata - Transfer metadata
   * @param options - Signing options, if not provided, nonce will be generated randomly and expiration will be 24 hours from now
   * @returns Promise with transfer response
   */
  async transfer(
    request: IApiTransferRequest,
    metadata?: ITransferMetadata,
    options?: ISigningOptions
  ): Promise<IApiTransferResponse> {
    // Make sure transfer metadata can only be set using the metadata parameter, not directly in the request
    if (request.transfer_metadata) {
      throw new Error(
        'transfer_metadata must be set using the metadata parameter, not directly in the request'
      );
    }

    if (metadata) {
      request.transfer_metadata = JSON.stringify(metadata);
    }
    if (!request.signature) {
      if (!this.wallet) {
        throw new Error('signing requires API secret');
      }
      const transferSignature = await signTransfer(request, this.wallet, this.config.env, options);
      request.signature = transferSignature;
    } else {
      validateISignature(request.signature);
    }
    const config = await this.authenticatedEndpoint();
    return this.tdgClient.transfer(request, config);
  }

  /**
   * Get transfer history
   * @returns Promise with transfer history response
   */
  async getTransferHistory(
    request: IApiTransferHistoryRequest
  ): Promise<IApiTransferHistoryResponse> {
    validateRequiredTimeRange(request.start_time, request.end_time);
    const config = await this.authenticatedEndpoint();
    const response = await this.tdgClient.transferHistory(request, config);
    return sanitizer.sanitizeTransferHistoryResponse(response);
  }

  /**
   * Get deposit history
   * @returns Promise with deposit history response
   */
  async getDepositHistory(request: IApiDepositHistoryRequest): Promise<IApiDepositHistoryResponse> {
    validateRequiredTimeRange(request.start_time, request.end_time);
    const config = await this.authenticatedEndpoint();
    const response = await this.tdgClient.depositHistory(request, config);
    return sanitizer.sanitizeDepositHistoryResponse(response);
  }

  /**
   * Get withdrawal history
   * @returns Promise with withdrawal history response
   */
  async getWithdrawalHistory(
    request: IApiWithdrawalHistoryRequest
  ): Promise<IApiWithdrawalHistoryResponse> {
    validateRequiredTimeRange(request.start_time, request.end_time);
    const config = await this.authenticatedEndpoint();
    const response = await this.tdgClient.withdrawalHistory(request, config);
    return sanitizer.sanitizeWithdrawalHistoryResponse(response);
  }

  /**
   * Deposit funds to the account using L1 bridge or direct transfer for Arbitrum
   * @param options - Deposit options
   * @returns Promise with deposit transaction hash
   */
  async deposit(options: IDepositOptions): Promise<string> {
    return this.depositService.deposit(options);
  }

  /**
   * Request deposit approval
   * @param request - Deposit approval request
   * @returns Promise with deposit approval response
   */
  async requestDepositApproval(
    request: IApiDepositApprovalRequest
  ): Promise<IDepositApprovalResponse> {
    return this.authenticatedPost<IApiDepositApprovalRequest, IDepositApprovalResponse>(
      `${this.edgeBaseUrl}/api/v1/deposit-approval`,
      request
    );
  }

  /**
   * Get current time
   * @returns Promise with current time in milliseconds since epoch
   */
  async getCurrentTime(): Promise<number> {
    const response = await this.get<any, { server_time: number }>(`${this.marketDataBaseUrl}/time`);
    return response.server_time;
  }

  /**
   * Get the Gravity chain ID for a given Rhino chain
   * @param rhinoChain - The Rhino chain to get the Gravity chain ID for
   * @returns The Gravity chain ID for the given Rhino chain and associated environment, or null if the chain ID is not found
   * Asssociation between Rhino and Gravity environment:
   * - DEV, STAGING - Rhino DEV
   * - TESTNET - Rhino STG
   * - PRODUCTION - Rhino PROD
   */
  async getGravityChainIDFromRhinoChain(rhinoChain: string): Promise<EChain | null> {
    let rhinoEnv: string;
    switch (this.config.env) {
      case EGrvtEnvironment.PRODUCTION:
        rhinoEnv = 'prod';
        break;
      case EGrvtEnvironment.TESTNET:
        rhinoEnv = 'stg';
        break;
      case EGrvtEnvironment.STAGING:
      case EGrvtEnvironment.DEV:
        rhinoEnv = 'dev';
        break;
      default:
        throw new Error('Invalid environment');
    }
    const response = await this.get<any, { chain_id: string }>(
      `${this.edgeBaseUrl}/api/v1/bridge/rhino-chain-id`,
      {
        chain: rhinoChain,
        env: rhinoEnv,
      }
    );
    if (!response.chain_id) {
      return null;
    }
    return response.chain_id as EChain;
  }

  async kyaCheckRhinoSDADeposit(
    senderAddress: string,
    rhinoChain: string,
    smartDepositAddress: string
  ): Promise<EKYACheckStatus> {
    const grvtChainId = await this.getGravityChainIDFromRhinoChain(rhinoChain);
    if (!grvtChainId) {
      throw new Error('Invalid Rhino chain');
    }
    const response = await this.authenticatedPost<
      IKYACheckRhinoSDADepositRequest,
      IKYACheckRhinoSDADepositResponse
    >(`${this.edgeBaseUrl}/api/v1/kya`, {
      sender_address: senderAddress,
      chain_id: grvtChainId,
      smart_deposit_address: smartDepositAddress,
    });
    return response.status;
  }

  private async authenticatedEndpoint(): Promise<AxiosRequestConfig> {
    await this.refreshCookie();
    return this.getAxiosConfig();
  }

  private getAxiosConfig(): AxiosRequestConfig {
    // Use a plain object, not AxiosHeaders: @grvt/client may have its own copy of axios, which
    // silently drops headers held in another copy's AxiosHeaders instance.
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    if (this.cookie?.gravity) {
      headers['Cookie'] = `gravity=${this.cookie.gravity}`;
    }
    if (this.cookie?.XGrvtAccountId) {
      headers['X-Grvt-Account-Id'] = this.cookie.XGrvtAccountId;
    }

    return {
      headers,
    };
  }
}
