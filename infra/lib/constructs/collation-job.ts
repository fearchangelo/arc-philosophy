import * as path from "node:path";
import * as cdk from "aws-cdk-lib";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as lambdaNode from "aws-cdk-lib/aws-lambda-nodejs";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as scheduler from "aws-cdk-lib/aws-scheduler";
import * as iam from "aws-cdk-lib/aws-iam";
import { Construct } from "constructs";
import { lambdaLogGroup } from "./alerts";

export interface CollationJobProps {
  table: dynamodb.Table;
}

// The one true cron in this system (docs/PLAN.md's Stack section) - every
// other background-ish thing (weekly topic publish, collation
// regeneration) is an explicit Admin action instead. Runs Monday 06:00 UTC
// so it captures the full Mon-Sun week that just ended.
export class CollationJob extends Construct {
  /** For error alarms (philosophy-stack.ts). */
  public readonly fn: lambdaNode.NodejsFunction;

  constructor(scope: Construct, id: string, props: CollationJobProps) {
    super(scope, id);

    const fn = new lambdaNode.NodejsFunction(this, "Handler", {
      entry: path.join(__dirname, "../../../api/src/jobs/generate-collation.ts"),
      handler: "handler",
      runtime: lambda.Runtime.NODEJS_22_X,
      memorySize: 256,
      timeout: cdk.Duration.seconds(30),
      logGroup: lambdaLogGroup(this, "HandlerLogs"),
      environment: { TABLE_NAME: props.table.tableName },
    });
    this.fn = fn;
    props.table.grantReadWriteData(fn);

    const schedulerRole = new iam.Role(this, "SchedulerRole", {
      assumedBy: new iam.ServicePrincipal("scheduler.amazonaws.com"),
    });
    fn.grantInvoke(schedulerRole);

    // EventBridge Scheduler applies tags to schedule *groups*, not to
    // individual schedules - a dedicated group (rather than the account's
    // `default` one) is otherwise pointless here, but it's what makes this
    // schedule identifiable as belonging to arc-philosophy at all. This is
    // ITaggable, so the stack-level `cdk.Tags.of()` aspect
    // (philosophy-stack.ts) reaches it without any tags prop needed here.
    const scheduleGroupName = "arc-philosophy";
    const scheduleGroup = new scheduler.CfnScheduleGroup(this, "ScheduleGroup", {
      name: scheduleGroupName,
    });

    const schedule = new scheduler.CfnSchedule(this, "WeeklySchedule", {
      scheduleExpression: "cron(0 6 ? * MON *)",
      scheduleExpressionTimezone: "UTC",
      flexibleTimeWindow: { mode: "OFF" },
      groupName: scheduleGroupName,
      target: {
        arn: fn.functionArn,
        roleArn: schedulerRole.roleArn,
      },
    });
    // `groupName` above is a plain string, not a Ref/GetAtt, so
    // CloudFormation can't infer this ordering on its own - the group
    // must exist before a schedule can be created inside it.
    schedule.addResourceDependency(scheduleGroup);
  }
}
