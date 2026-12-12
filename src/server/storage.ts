import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  CreateBucketCommand,
  HeadBucketCommand,
} from "@aws-sdk/client-s3";
const s3 = new S3Client({
  endpoint: process.env.S3_ENDPOINT ?? "http://127.0.0.1:8333",
  region: "us-east-1",
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY ?? "",
    secretAccessKey: process.env.S3_SECRET_KEY ?? "",
  },
});
const Bucket = process.env.S3_BUCKET ?? "workspace";
export async function ensureBucket() {
  try {
    await s3.send(new HeadBucketCommand({ Bucket }));
  } catch {
    await s3.send(new CreateBucketCommand({ Bucket }));
  }
}
export async function put(Key: string, Body: Buffer) {
  await s3.send(new PutObjectCommand({ Bucket, Key, Body }), {
    abortSignal: AbortSignal.timeout(45000),
  });
}
export async function remove(Key: string) {
  await s3.send(new DeleteObjectCommand({ Bucket, Key }));
}
export async function stream(Key: string) {
  const result = await s3.send(new GetObjectCommand({ Bucket, Key }));
  return result.Body!.transformToWebStream();
}
