import * as cdk from "aws-cdk-lib";
import * as cloudwatch from "aws-cdk-lib/aws-cloudwatch";
import * as actions from "aws-cdk-lib/aws-cloudwatch-actions";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as logs from "aws-cdk-lib/aws-logs";
import * as sns from "aws-cdk-lib/aws-sns";
import * as subscriptions from "aws-cdk-lib/aws-sns-subscriptions";
import { Construct } from "constructs";

export interface AlertsProps {
  /** Where every alarm goes. SNS sends one confirmation email first. */
  emailAddress: string;
}

// The operational floor for a product with accepted downtime (docs/PLAN.md
// -> Operational Concerns): an email when something is actually failing,
// rather than finding out from a user. One SNS topic, a handful of
// "errors > 0" alarms, and logs that expire instead of piling up forever.
export class Alerts extends Construct {
  public readonly topic: sns.Topic;

  constructor(scope: Construct, id: string, props: AlertsProps) {
    super(scope, id);
    this.topic = new sns.Topic(this, "Topic", { displayName: "arc-philosophy alerts" });
    this.topic.addSubscription(new subscriptions.EmailSubscription(props.emailAddress));
  }

  /** Emails when the function reports any invocation errors in a period. */
  alarmOnErrors(fn: lambda.IFunction, id: string, description: string): void {
    const alarm = new cloudwatch.Alarm(this, id, {
      alarmDescription: description,
      metric: fn.metricErrors({ period: cdk.Duration.minutes(5), statistic: "sum" }),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      // No invocations is not a problem.
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    alarm.addAlarmAction(new actions.SnsAction(this.topic));
    alarm.addOkAction(new actions.SnsAction(this.topic));
  }

  /** Emails when the metric reaches `threshold` in a period (default: any non-zero value). */
  alarmOnMetric(metric: cloudwatch.IMetric, id: string, description: string, threshold = 1): void {
    const alarm = new cloudwatch.Alarm(this, id, {
      alarmDescription: description,
      metric,
      threshold,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    alarm.addAlarmAction(new actions.SnsAction(this.topic));
    alarm.addOkAction(new actions.SnsAction(this.topic));
  }
}

// Three months of Lambda logs, then gone - without this every function's
// log group keeps everything forever. Passed as `logGroup` to each
// NodejsFunction (the old, auto-created /aws/lambda/<name> groups stay
// until someone deletes them by hand).
export function lambdaLogGroup(scope: Construct, id: string): logs.LogGroup {
  return new logs.LogGroup(scope, id, {
    retention: logs.RetentionDays.THREE_MONTHS,
    removalPolicy: cdk.RemovalPolicy.DESTROY,
  });
}
