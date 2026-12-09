import { ipcMain } from 'electron';
import type {
  CloudStorageConfig,
  CloudProvider,
  S3Config,
} from '../../types/frontend';
import type {
  UploadFileRequest,
  UploadFolderRequest,
  CreateBucketRequest,
  DeleteObjectRequest,
  CreateFolderRequest,
  DeleteBucketRequest,
  DownloadObjectRequest,
  DownloadFolderRequest,
} from '../../types/ipc';
import { CloudExplorerService, CloudPreviewService } from '../services';

const handlerChannels = [
  'cloudExplorer:listBuckets',
  'cloudExplorer:listObjects',
  'cloudExplorer:getFolderMetadata',
  'cloudExplorer:getDownloadUrl',
  'cloudExplorer:testConnection',
  'cloudExplorer:previewData',
  'cloudExplorer:uploadFile',
  'cloudExplorer:createBucket',
  'cloudExplorer:deleteObject',
  'cloudExplorer:createFolder',
  'cloudExplorer:deleteBucket',
  'cloudExplorer:uploadFolder',
  'cloudExplorer:downloadObject',
  'cloudExplorer:downloadFolder',
];

const removeCloudExplorerIpcHandlers = () => {
  handlerChannels.forEach((channel) => {
    ipcMain.removeHandler(channel);
  });
};

const registerCloudExplorerHandlers = () => {
  removeCloudExplorerIpcHandlers();

  ipcMain.handle(
    'cloudExplorer:listBuckets',
    async (
      _event,
      {
        provider,
        config,
      }: {
        provider: CloudProvider;
        config: CloudStorageConfig;
      },
    ) => {
      return CloudExplorerService.listBuckets(provider, config);
    },
  );

  ipcMain.handle(
    'cloudExplorer:listObjects',
    async (
      _event,
      {
        provider,
        config,
        bucketName,
        continuationToken,
        prefix = '',
      }: {
        provider: CloudProvider;
        config: CloudStorageConfig;
        bucketName: string;
        continuationToken?: string;
        prefix?: string;
      },
    ) => {
      return CloudExplorerService.listObjects(
        provider,
        config,
        bucketName,
        continuationToken,
        prefix,
      );
    },
  );

  ipcMain.handle(
    'cloudExplorer:getFolderMetadata',
    async (
      _event,
      {
        provider,
        config,
        bucketName,
        prefix,
      }: {
        provider: CloudProvider;
        config: CloudStorageConfig;
        bucketName: string;
        prefix: string;
      },
    ) =>
      CloudExplorerService.getFolderMetadata(
        provider,
        config,
        bucketName,
        prefix,
      ),
  );

  ipcMain.handle(
    'cloudExplorer:getDownloadUrl',
    async (
      _event,
      {
        provider,
        config,
        bucketName,
        objectName,
      }: {
        provider: CloudProvider;
        config: CloudStorageConfig;
        bucketName: string;
        objectName: string;
      },
    ) => {
      return CloudExplorerService.getDownloadUrl(
        provider,
        config,
        bucketName,
        objectName,
      );
    },
  );

  ipcMain.handle(
    'cloudExplorer:testConnection',
    async (
      _event,
      {
        provider,
        config,
      }: {
        provider: CloudProvider;
        config: CloudStorageConfig;
      },
    ) => {
      // Add validation to ensure config is not undefined
      if (!config) {
        throw new Error('Config is undefined');
      }

      // Validate required fields based on provider
      if (provider === 'aws') {
        const s3Config = config as S3Config;
        if (
          !s3Config.region ||
          (s3Config.authMode === 'public'
            ? !s3Config.bucket?.trim()
            : !s3Config.accessKeyId || !s3Config.secretAccessKey)
        ) {
          throw new Error('Invalid AWS config: missing required fields.');
        }
      } else if (provider === 'minio') {
        const minioConfig = config as any;
        if (
          !minioConfig.endpoint ||
          !minioConfig.accessKeyId ||
          !minioConfig.secretAccessKey
        ) {
          throw new Error(
            `Invalid MinIO config: missing required fields. Received: ${JSON.stringify(minioConfig)}`,
          );
        }
      } else if (provider === 'cloudflare-r2') {
        const r2Config = config as any;
        if (
          !r2Config.accountId ||
          !r2Config.accessKeyId ||
          !r2Config.secretAccessKey
        ) {
          throw new Error(
            `Invalid Cloudflare R2 config: missing required fields. Received: ${JSON.stringify(r2Config)}`,
          );
        }
      } else if (provider === 'backblaze-b2') {
        const b2Config = config as any;
        if (!b2Config.applicationKeyId || !b2Config.applicationKey) {
          throw new Error(
            `Invalid Backblaze B2 config: missing required fields. Received: ${JSON.stringify(b2Config)}`,
          );
        }
      } else if (provider === 'rustfs') {
        const rustfsConfig = config as any;
        if (
          !rustfsConfig.endpoint ||
          !rustfsConfig.accessKeyId ||
          !rustfsConfig.secretAccessKey
        ) {
          throw new Error(
            `Invalid rustfs config: missing required fields. Received: ${JSON.stringify(rustfsConfig)}`,
          );
        }
      } else if (provider === 'garage') {
        const garageConfig = config as any;
        if (
          !garageConfig.endpoint ||
          !garageConfig.accessKeyId ||
          !garageConfig.secretAccessKey
        ) {
          throw new Error(
            `Invalid Garage config: missing required fields. Received: ${JSON.stringify(garageConfig)}`,
          );
        }
      }

      return CloudExplorerService.testConnection(provider, config);
    },
  );

  ipcMain.handle(
    'cloudExplorer:previewData',
    async (
      _event,
      {
        provider,
        config,
        bucketName,
        objectName,
        previewType = 'sample',
        pageSize = 25,
        page = 0,
        whereClause = '',
        filterConditions = [],
        knownTotalRows,
        customSql,
      }: {
        provider: CloudProvider;
        config: CloudStorageConfig;
        bucketName: string;
        objectName: string;
        previewType?: 'sample' | 'schema' | 'stats' | 'custom-sql';
        pageSize?: number;
        page?: number;
        whereClause?: string;
        filterConditions?: any[];
        knownTotalRows?: number;
        customSql?: string;
      },
    ) => {
      const objectPath = CloudPreviewService.getCloudUrl(
        provider,
        bucketName,
        objectName,
      );
      return CloudPreviewService.previewCloudData({
        provider,
        cloudConfig: config,
        objectPath,
        previewType,
        pageSize,
        page,
        whereClause,
        filterConditions,
        knownTotalRows,
        customSql,
      });
    },
  );

  ipcMain.handle(
    'cloudExplorer:uploadFile',
    async (event, params: UploadFileRequest) => {
      return CloudExplorerService.uploadFile(params, event.sender);
    },
  );

  ipcMain.handle(
    'cloudExplorer:createBucket',
    async (_event, params: CreateBucketRequest) => {
      return CloudExplorerService.createBucket(params);
    },
  );

  ipcMain.handle(
    'cloudExplorer:deleteObject',
    async (event, params: DeleteObjectRequest) => {
      return CloudExplorerService.deleteObject(params, event.sender);
    },
  );

  ipcMain.handle(
    'cloudExplorer:createFolder',
    async (_event, params: CreateFolderRequest) => {
      return CloudExplorerService.createFolder(params);
    },
  );

  ipcMain.handle(
    'cloudExplorer:deleteBucket',
    async (_event, params: DeleteBucketRequest) => {
      return CloudExplorerService.deleteBucket(params);
    },
  );

  ipcMain.handle(
    'cloudExplorer:uploadFolder',
    async (event, params: UploadFolderRequest) => {
      return CloudExplorerService.uploadFolder(params, event.sender);
    },
  );

  ipcMain.handle(
    'cloudExplorer:downloadFolder',
    async (_event, params: DownloadFolderRequest) =>
      CloudExplorerService.downloadFolder(params),
  );

  ipcMain.handle(
    'cloudExplorer:downloadObject',
    async (_event, params: DownloadObjectRequest) => {
      return CloudExplorerService.downloadObject(params);
    },
  );
};

export default registerCloudExplorerHandlers;
