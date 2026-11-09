import * as path from "node:path";
import * as cdk from "aws-cdk-lib";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as lambdaNode from "aws-cdk-lib/aws-lambda-nodejs";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as scheduler from "aws-cdk-lib/aws-scheduler";
import * as iam from "aws-cdk-lib/aws-iam";
import { Construct } from "constructs";
import { lambdaLogGroup } from "./alerts";

export interface MeetingReminderJobProps {
  table: dynamodb.Table;
}

// A second EventBridge-scheduled job alongside collation-job.ts's -
// sends the Monday "meeting this week" and meeting-day "meeting today"
// reminders to members who haven't RSVP'd (api/src/jobs/send-meeting-
// reminders.ts). Runs hourly so each group hears in its own local
// morning; idempotency (notifications/repo.ts's createNotification,
// keyed by chapter+date) is what prevents duplicates, not the schedule.
export class MeetingReminderJob extends Construct {
  // Exposed so philosophy-stack.ts can grant it the web bucket and the
  // WEB_BUCKET_NAME/WEB_URL env vars once WebFrontend exists - same
  // reason and wiring as PhilosophyApi.handlerFn (meeting link previews,
  // api/src/meetings/og-snapshot.ts).
  public readonly fn: lambdaNode.NodejsFunction;

  constructor(scope: Construct, id: string, props: MeetingReminderJobProps) {
    super(scope, id);

    const fn = new lambdaNode.NodejsFunction(this, "Handler", {
      entry: path.join(__dirname, "../../../api/src/jobs/send-meeting-reminders.ts"),
      handler: "handler",
      runtime: lambda.Runtime.NODEJS_24_X,
      memorySize: 256,
      // Every member of every active chapter, times however many meetings
      // land in the 7-day window - collation-job's 30s default is too
      // tight once there are enough chapters/members for this to matter.
      timeout: cdk.Duration.minutes(5),
      logGroup: lambdaLogGroup(this, "HandlerLogs"),
      environment: { TABLE_NAME: props.table.tableName },
    });
    this.fn = fn;
    props.table.grantReadWriteData(fn);

    const schedulerRole = new iam.Role(this, "SchedulerRole", {
      assumedBy: new iam.ServicePrincipal("scheduler.amazonaws.com"),
    });
    fn.grantInvoke(schedulerRole);

    // Its own group, not collation-job.ts's "arc-philosophy" one - a
    // second CfnScheduleGroup with that same name would collide with the
    // one that construct already creates.
    const scheduleGroupName = "arc-philosophy-notifications";
    const scheduleGroup = new scheduler.CfnScheduleGroup(this, "ScheduleGroup", {
      name: scheduleGroupName,
    });

    const schedule = new scheduler.CfnSchedule(this, "HourlyReminderSchedule", {
      scheduleExpression: "cron(0 * * * ? *)",
      scheduleExpressionTimezone: "UTC",
      flexibleTimeWindow: { mode: "OFF" },
      groupName: scheduleGroupName,
      target: {
        arn: fn.functionArn,
        roleArn: schedulerRole.roleArn,
        input: JSON.stringify({ task: "reminders" }),
      },
    });
    schedule.addResourceDependency(scheduleGroup);

    // Meeting link previews pick up dates newly entering the upcoming
    // window once a day, as before.
    const dailySchedule = new scheduler.CfnSchedule(this, "DailySchedule", {
      scheduleExpression: "cron(0 13 * * ? *)",
      scheduleExpressionTimezone: "UTC",
      flexibleTimeWindow: { mode: "OFF" },
      groupName: scheduleGroupName,
      target: {
        arn: fn.functionArn,
        roleArn: schedulerRole.roleArn,
        input: JSON.stringify({ task: "og-snapshots" }),
      },
    });
    dailySchedule.addResourceDependency(scheduleGroup);

    // Right after the weekly topic goes out (Sunday 9 PM Eastern - see the
    // Facilitator guide), refresh only the meeting link previews so shared
    // links show the new topic that night, not the next morning. Eastern
    // time zone so it follows daylight saving.
    const topicSchedule = new scheduler.CfnSchedule(this, "SundayTopicSchedule", {
      scheduleExpression: "cron(15 21 ? * SUN *)",
      scheduleExpressionTimezone: "America/Toronto",
      flexibleTimeWindow: { mode: "OFF" },
      groupName: scheduleGroupName,
      target: {
        arn: fn.functionArn,
        roleArn: schedulerRole.roleArn,
        input: JSON.stringify({ task: "og-snapshots" }),
      },
    });
    topicSchedule.addResourceDependency(scheduleGroup);
  }
}
