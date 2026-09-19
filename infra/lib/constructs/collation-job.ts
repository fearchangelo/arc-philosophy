import * as path from "node:path";
import * as cdk from "aws-cdk-lib";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as lambdaNode from "aws-cdk-lib/aws-lambda-nodejs";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as scheduler from "aws-cdk-lib/aws-scheduler";
import * as iam from "aws-cdk-lib/aws-iam";
import { Construct } from "constructs";

export interface CollationJobProps {
  table: dynamodb.Table;
}

// The one true cron in this system (docs/PLAN.md's Stack section) - every
// other background-ish thing (weekly topic publish, collation
// regeneration) is an explicit Admin action instead. Runs Monday 06:00 UTC
// so it captures the full Mon-Sun week that just ended.
export class CollationJob extends Construct {
  constructor(scope: Construct, id: string, props: CollationJobProps) {
    super(scope, id);

    const fn = new lambdaNode.NodejsFunction(this, "Handler", {
      entry: path.join(__dirname, "../../../api/src/jobs/generate-collation.ts"),
      handler: "handler",
      runtime: lambda.Runtime.NODEJS_22_X,
      memorySize: 256,
      timeout: cdk.Duration.seconds(30),
      environment: { TABLE_NAME: props.table.tableName },
    });
    props.table.grantReadWriteData(fn);

    const schedulerRole = new iam.Role(this, "SchedulerRole", {
      assumedBy: new iam.ServicePrincipal("scheduler.amazonaws.com"),
    });
    fn.grantInvoke(schedulerRole);

    new scheduler.CfnSchedule(this, "WeeklySchedule", {
      scheduleExpression: "cron(0 6 ? * MON *)",
      scheduleExpressionTimezone: "UTC",
      flexibleTimeWindow: { mode: "OFF" },
      target: {
        arn: fn.functionArn,
        roleArn: schedulerRole.roleArn,
      },
    });
  }
}
